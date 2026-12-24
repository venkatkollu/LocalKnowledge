import { useEffect } from "react";
import { useNavigate } from "react-router";

const GO_TO: Record<string, string> = {
  d: "/dashboard",
  n: "/notes",
  t: "/tasks",
  c: "/calendar",
  f: "/focus",
  h: "/habits",
  k: "/collections",
  a: "/",
};

function isEditingField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}

/**
 * Gmail-style navigation: press G then D/N/T/C/F/H/K/A.
 * Cmd/Ctrl+N opens a new note when the user is not typing in a field.
 */
export function useGlobalShortcuts() {
  const navigate = useNavigate();

  useEffect(() => {
    let gPressed = false;
    let timer: number | undefined;

    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      const editing = isEditingField(event.target);

      if (mod && key === "n" && !event.shiftKey && !event.altKey && !editing) {
        event.preventDefault();
        navigate("/notes?new=1");
        return;
      }
      if (mod || event.altKey || editing) return;

      if (key === "g") {
        gPressed = true;
        if (timer) window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          gPressed = false;
        }, 800);
        return;
      }
      if (gPressed) {
        const to = GO_TO[key];
        gPressed = false;
        if (to) {
          event.preventDefault();
          navigate(to);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (timer) window.clearTimeout(timer);
    };
  }, [navigate]);
}
