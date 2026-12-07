import { useEffect } from 'react';

/** Centered dialog holding a small form (for example "Change password"). Esc or the backdrop cancels. */
export function FormDialog({ open, title, text, submitLabel, busyLabel, busy, onCancel, onSubmit, children }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event) => event.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button type="button" aria-label="Cancel" className="absolute inset-0 bg-[#0F1B2D]/40" onClick={onCancel} />
      <form
        role="dialog"
        aria-modal="true"
        aria-label={title}
        noValidate
        onSubmit={onSubmit}
        className="card relative flex w-full max-w-md flex-col gap-4 p-6 shadow-2xl"
      >
        <div>
          <h2 className="m-0 text-lg font-semibold">{title}</h2>
          {text && <p className="mb-0 mt-2 text-sm leading-relaxed text-ink-2">{text}</p>}
        </div>
        {children}
        <div className="flex justify-end gap-2.5">
          <button type="button" className="btn-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? busyLabel : submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
}

/** A labelled password input with its error or hint underneath. */
export function PasswordField({ label, value, error, hint, autoComplete, autoFocus, onChange }) {
  return (
    <label className="label">
      {label}
      <input
        type="password"
        className={`input font-normal ${error ? 'input-error' : ''}`}
        value={value}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? <span className="field-error">{error}</span> : hint && <span className="hint">{hint}</span>}
    </label>
  );
}
