import { useEffect, useState, type ReactNode } from "react";

function useEscape(onClose: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
}

/** Reference-styled dialog. Render it conditionally when it should be visible. */
export function Modal({
  onClose,
  children,
}: {
  onClose: () => void;
  children: ReactNode;
}) {
  useEscape(onClose);
  return (
    <div
      className="modal open"
      role="dialog"
      aria-modal="true"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-card">{children}</div>
    </div>
  );
}

export function ConfirmModal({
  title,
  text,
  actionLabel = "Delete",
  onConfirm,
  onClose,
}: {
  title: string;
  text: ReactNode;
  actionLabel?: string;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal onClose={onClose}>
      <h3>{title}</h3>
      <p>{text}</p>
      <div className="m-actions">
        <button type="button" className="btn ghost sm" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn danger sm"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void Promise.resolve(onConfirm()).finally(() => {
              setBusy(false);
              onClose();
            });
          }}
        >
          {actionLabel}
        </button>
      </div>
    </Modal>
  );
}

export function InputModal({
  title,
  initialValue = "",
  placeholder = "Name",
  actionLabel = "Create",
  onSubmit,
  onClose,
}: {
  title: string;
  initialValue?: string;
  placeholder?: string;
  actionLabel?: string;
  onSubmit: (value: string) => void | Promise<void>;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initialValue);
  const [busy, setBusy] = useState(false);

  const submit = () => {
    const clean = value.trim();
    if (!clean || busy) return;
    setBusy(true);
    void Promise.resolve(onSubmit(clean)).finally(() => {
      setBusy(false);
      onClose();
    });
  };

  return (
    <Modal onClose={onClose}>
      <h3>{title}</h3>
      <input
        autoFocus
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            submit();
          }
        }}
        placeholder={placeholder}
        aria-label={title}
      />
      <div className="m-actions">
        <button type="button" className="btn ghost sm" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn primary sm"
          disabled={!value.trim() || busy}
          onClick={submit}
        >
          {actionLabel}
        </button>
      </div>
    </Modal>
  );
}
