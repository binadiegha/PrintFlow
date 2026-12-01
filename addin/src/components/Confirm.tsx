import { useEffect, useState } from "react";

// Office add-ins don't support window.confirm/alert/prompt, so these dialogs are in-app.

interface Request {
  message: string;
  confirmLabel: string;
  danger?: boolean;
  /** When set, the dialog shows a text field with this initial value. */
  input?: string;
  resolve: (result: string | null) => void;
}

let show: ((r: Request) => void) | null = null;

export function confirmDialog(message: string, opts: { confirmLabel?: string; danger?: boolean } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    if (!show) return resolve(false);
    show({ message, confirmLabel: opts.confirmLabel ?? "OK", danger: opts.danger, resolve: (r) => resolve(r !== null) });
  });
}

/** Asks for a line of text. Resolves to the trimmed text, or null when cancelled. */
export function promptDialog(message: string, initial = "", opts: { confirmLabel?: string } = {}): Promise<string | null> {
  return new Promise((resolve) => {
    if (!show) return resolve(null);
    show({ message, confirmLabel: opts.confirmLabel ?? "OK", input: initial, resolve });
  });
}

export function ConfirmHost() {
  const [req, setReq] = useState<Request | null>(null);
  const [text, setText] = useState("");
  useEffect(() => {
    show = (r) => {
      setText(r.input ?? "");
      setReq(r);
    };
    return () => { show = null; };
  }, []);
  if (!req) return null;
  const isPrompt = req.input !== undefined;
  const close = (ok: boolean) => {
    req.resolve(ok ? (isPrompt ? text.trim() : "") : null);
    setReq(null);
  };
  const canConfirm = !isPrompt || text.trim().length > 0;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close(false)}
      onKeyDown={(e) => {
        if (e.key === "Escape") close(false);
        if (e.key === "Enter" && canConfirm) close(true);
      }}>
      <div className="modal confirm" role={isPrompt ? "dialog" : "alertdialog"} aria-modal>
        <p>{req.message}</p>
        {isPrompt && (
          <input className="input" autoFocus value={text} maxLength={80}
            onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} />
        )}
        <div className="form-footer">
          <button className="btn outline" onClick={() => close(false)}>Cancel</button>
          <button className={`btn ${req.danger ? "danger-solid" : "primary"}`} autoFocus={!isPrompt} disabled={!canConfirm}
            onClick={() => close(true)}>
            {req.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
