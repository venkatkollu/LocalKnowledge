import { useEffect, useState } from "react";
import { fetchStorage, type StorageSnapshot } from "@/api/storage";
import { EmptyNote, Panel, Stat } from "@/components/system/panels";
import { formatBytes, formatCount } from "@/lib/format";

export function StorageContent() {
  const [snapshot, setSnapshot] = useState<StorageSnapshot | null>(null);
  useEffect(() => {
    void fetchStorage().then(setSnapshot).catch(() => setSnapshot(null));
  }, []);
  if (!snapshot) {
    return <EmptyNote>Could not load storage statistics.</EmptyNote>;
  }
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Stat label="Documents" value={formatCount(snapshot.documents)} />
        <Stat label="Originals" value={formatBytes(snapshot.originalBytes)} />
        <Stat label="Active chunks" value={formatCount(snapshot.chunks)} />
      </div>
      <Panel title="Storage adapter" description={snapshot.storage}>
        <p className="break-all font-mono text-[11px] text-muted-foreground">
          {snapshot.dataDirectory}
        </p>
      </Panel>
    </div>
  );
}
