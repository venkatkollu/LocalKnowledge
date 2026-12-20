import { Button } from "@/components/ui/button";
import type { GraphLayout, GraphNode } from "@/lib/graph-layout";
import { cn } from "@/lib/utils";
import type { Tone } from "@/components/StatusDot";
import { Maximize2, Minus, Plus } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

const TONE_COLOR: Record<Tone, string> = {
  ok: "var(--term-ok)",
  warn: "var(--term-warn)",
  info: "var(--term-info)",
  bad: "var(--term-bad)",
  idle: "var(--term-dim)",
};

interface Viewport {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface DragState {
  pointerId: number;
  clientX: number;
  clientY: number;
  viewX: number;
  viewY: number;
  scale: number;
}

export interface GraphCanvasProps {
  layout: GraphLayout;
  selectedId: string | null;
  focusDocId: string | null;
  loading?: boolean;
  error?: string | null;
  onNodeClick: (node: GraphNode) => void;
  className?: string;
}

function edgePath(source: GraphNode, target: GraphNode): string {
  const x1 = source.x + source.w;
  const y1 = source.y + source.h / 2;
  const x2 = target.x;
  const y2 = target.y + target.h / 2;
  const mid = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * SVG lineage canvas. The viewBox is the source of truth, so zooming stays
 * crisp and the graph fits any viewport without measuring text. Zoom is
 * cursor-anchored; dragging pans. All controls are also buttons for keyboard
 * and touch users.
 */
export function GraphCanvas({
  layout,
  selectedId,
  focusDocId,
  loading = false,
  error = null,
  onNodeClick,
  className,
}: GraphCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const [view, setView] = useState<Viewport>(() => ({
    x: 0,
    y: 0,
    w: layout.width,
    h: layout.height,
  }));

  const minWidth = Math.min(260, layout.width);
  const maxWidth = layout.width * 1.6;

  const zoomAt = useCallback(
    (factor: number, anchor?: { x: number; y: number }) => {
      setView((current) => {
        const width = clamp(current.w * factor, minWidth, maxWidth);
        const scale = width / current.w;
        const ax = anchor?.x ?? current.x + current.w / 2;
        const ay = anchor?.y ?? current.y + current.h / 2;
        return {
          x: ax - (ax - current.x) * scale,
          y: ay - (ay - current.y) * scale,
          w: width,
          h: current.h * scale,
        };
      });
    },
    [minWidth, maxWidth],
  );

  const fit = useCallback(() => {
    setView({ x: 0, y: 0, w: layout.width, h: layout.height });
  }, [layout.width, layout.height]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const matrix = svg.getScreenCTM();
      if (!matrix) return;
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(
        matrix.inverse(),
      );
      zoomAt(Math.exp(event.deltaY * 0.0014), { x: point.x, y: point.y });
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix) return;
    dragRef.current = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      viewX: view.x,
      viewY: view.y,
      scale: matrix.a || 1,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setView((current) => ({
      ...current,
      x: drag.viewX - (event.clientX - drag.clientX) / drag.scale,
      y: drag.viewY - (event.clientY - drag.clientY) / drag.scale,
    }));
  };

  const endDrag = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const zoomPercent = Math.max(1, Math.round((layout.width / view.w) * 100));

  return (
    <div
      className={cn(
        "term-grid relative min-h-0 flex-1 overflow-hidden bg-background",
        className,
      )}
    >
      <svg
        ref={svgRef}
        role="group"
        aria-label="Workspace knowledge graph"
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        preserveAspectRatio="xMidYMid meet"
        className="h-full w-full cursor-grab touch-none select-none active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={fit}
      >
        <g>
          {layout.edges.map((edge) => {
            const source = layout.nodes.find((node) => node.id === edge.source);
            const target = layout.nodes.find((node) => node.id === edge.target);
            if (!source || !target) return null;
            const active =
              selectedId !== null &&
              (edge.source === selectedId || edge.target === selectedId);
            const dim =
              focusDocId !== null &&
              edge.docId !== undefined &&
              edge.docId !== focusDocId;
            return (
              <path
                key={edge.id}
                d={edgePath(source, target)}
                fill="none"
                stroke={active ? "var(--term-ok)" : "var(--border)"}
                strokeWidth={active ? 1.5 : 1}
                className="graph-edge"
                data-dim={dim}
              />
            );
          })}

          {layout.nodes.map((node) => {
            const selected = node.id === selectedId;
            const dim =
              focusDocId !== null &&
              node.kind !== "workspace" &&
              node.docId !== focusDocId;
            const color = TONE_COLOR[node.tone];
            const surface =
              node.kind === "workspace"
                ? "color-mix(in oklab, var(--term-ok) 9%, var(--card))"
                : node.kind === "more"
                  ? "var(--background)"
                  : "var(--card)";
            const mono =
              node.kind === "chunk"
                ? "var(--term-mono)"
                : "var(--font-ui)";
            return (
              <g
                key={node.id}
                role="button"
                tabIndex={0}
                aria-label={node.tooltip}
                aria-current={selected ? "true" : undefined}
                data-dim={dim}
                className="graph-node"
                onPointerDown={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  onNodeClick(node);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onNodeClick(node);
                  }
                }}
              >
                <title>{node.tooltip}</title>
                <rect
                  className="graph-node-surface"
                  x={node.x}
                  y={node.y}
                  width={node.w}
                  height={node.h}
                  rx={node.kind === "chunk" || node.kind === "more" ? 6 : 8}
                  fill={surface}
                  stroke={
                    selected
                      ? "var(--term-ok)"
                      : node.kind === "more"
                        ? "var(--border)"
                        : color
                  }
                  strokeOpacity={selected ? 1 : node.kind === "chunk" ? 0.32 : 0.5}
                  strokeWidth={selected ? 1.6 : 1}
                  strokeDasharray={node.kind === "more" ? "4 4" : undefined}
                />

                {node.kind === "workspace" ? (
                  <>
                    <text
                      x={node.x + 12}
                      y={node.y + 20}
                      fill="var(--term-ok)"
                      fontSize={9}
                      fontWeight={600}
                      letterSpacing="0.14em"
                    >
                      WORKSPACE
                    </text>
                    <text
                      x={node.x + 12}
                      y={node.y + 42}
                      fill="var(--foreground)"
                      fontSize={13}
                      fontWeight={640}
                    >
                      {node.label}
                    </text>
                    <text
                      x={node.x + 12}
                      y={node.y + 59}
                      fill="var(--muted-foreground)"
                      fontSize={10}
                    >
                      {node.meta}
                    </text>
                  </>
                ) : null}

                {node.kind === "document" ? (
                  <>
                    <circle
                      cx={node.x + 12}
                      cy={node.y + node.h / 2}
                      r={2.6}
                      fill={color}
                    />
                    <text
                      x={node.x + 21}
                      y={node.y + node.h / 2}
                      dominantBaseline="central"
                      fill="var(--foreground)"
                      fontSize={11}
                    >
                      {node.label}
                    </text>
                    <text
                      x={node.x + node.w - 10}
                      y={node.y + node.h / 2}
                      dominantBaseline="central"
                      textAnchor="end"
                      fill="var(--muted-foreground)"
                      fontSize={9.5}
                    >
                      {node.meta}
                    </text>
                  </>
                ) : null}

                {node.kind === "version" ? (
                  <>
                    {node.current ? (
                      <rect
                        x={node.x + 2}
                        y={node.y + 5}
                        width={2.5}
                        height={node.h - 10}
                        rx={1.25}
                        fill="var(--term-ok)"
                      />
                    ) : null}
                    <text
                      x={node.x + 12}
                      y={node.y + node.h / 2}
                      dominantBaseline="central"
                      fill="var(--foreground)"
                      fontSize={11}
                      fontWeight={600}
                    >
                      {node.label}
                    </text>
                    <text
                      x={node.x + node.w - 10}
                      y={node.y + node.h / 2}
                      dominantBaseline="central"
                      textAnchor="end"
                      fill="var(--muted-foreground)"
                      fontSize={9.5}
                    >
                      {node.meta}
                    </text>
                  </>
                ) : null}

                {node.kind === "chunk" ? (
                  <>
                    <text
                      x={node.x + 11}
                      y={node.y + node.h / 2}
                      dominantBaseline="central"
                      fill="var(--foreground)"
                      fontSize={9.5}
                      fontFamily={mono}
                    >
                      {node.label}
                    </text>
                    <text
                      x={node.x + node.w - 10}
                      y={node.y + node.h / 2}
                      dominantBaseline="central"
                      textAnchor="end"
                      fill="var(--muted-foreground)"
                      fontSize={9}
                      fontFamily="var(--term-mono)"
                    >
                      {node.meta}
                    </text>
                  </>
                ) : null}

                {node.kind === "more" ? (
                  <text
                    x={node.x + node.w / 2}
                    y={node.y + node.h / 2}
                    dominantBaseline="central"
                    textAnchor="middle"
                    fill="var(--muted-foreground)"
                    fontSize={9.5}
                  >
                    {node.label}
                  </text>
                ) : null}
              </g>
            );
          })}
        </g>
      </svg>

      <div className="absolute top-3 right-3 flex items-center gap-0.5 rounded-lg border border-border bg-card/92 p-1 shadow-sm backdrop-blur">
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => zoomAt(0.8)}
          aria-label="Zoom out"
          title="Zoom out"
        >
          <Minus className="size-3.5" />
        </Button>
        <button
          type="button"
          onClick={fit}
          title="Fit to screen"
          className="min-w-11 rounded-md px-1 py-1 text-[10px] font-medium tabular-nums text-muted-foreground transition-colors duration-[var(--dur-quick)] hover:text-foreground"
        >
          {zoomPercent}%
        </button>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => zoomAt(1.25)}
          aria-label="Zoom in"
          title="Zoom in"
        >
          <Plus className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={fit}
          aria-label="Fit graph to screen"
          title="Fit graph to screen"
        >
          <Maximize2 className="size-3.5" />
        </Button>
      </div>

      {loading ? (
        <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-2 rounded-lg border border-border bg-card/92 px-2.5 py-1.5 text-[10.5px] text-muted-foreground shadow-sm backdrop-blur">
          <span className="size-1.5 animate-pulse rounded-full bg-[var(--term-info)]" />
          Loading chunks…
        </div>
      ) : null}

      {error ? (
        <div className="absolute top-3 left-3 max-w-xs rounded-lg border border-[var(--term-bad)]/40 bg-[var(--term-bad)]/10 px-2.5 py-1.5 text-[10.5px] text-[var(--term-bad)]">
          {error}
        </div>
      ) : null}

      <p className="pointer-events-none absolute bottom-3 left-3 rounded-md bg-background/80 px-1.5 py-0.5 text-[9.5px] text-muted-foreground/80 backdrop-blur">
        Drag to pan · Scroll to zoom · Double-click to fit
      </p>
    </div>
  );
}
