import { useEffect, type ReactNode } from 'react';
import { Icon } from './Icon';

/** Side panel (full screen on phones). Esc closes it. */
export function Drawer({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button type="button" aria-label="Close panel" className="absolute inset-0 bg-[#0F1B2D]/30" onClick={onClose} />
      <aside aria-label={label} className="relative flex h-full w-full max-w-[460px] flex-col overflow-y-auto border-l border-line bg-white shadow-2xl">
        <button type="button" aria-label="Close" onClick={onClose} className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-lg text-ink-2 hover:bg-page">
          <Icon name="close" size={16} />
        </button>
        {children}
      </aside>
    </div>
  );
}

/** Simple confirm dialog for actions like "Retire vessel". */
export function ConfirmDialog(props: {
  open: boolean;
  title: string;
  text: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!props.open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button type="button" aria-label="Cancel" className="absolute inset-0 bg-[#0F1B2D]/40" onClick={props.onCancel} />
      <div role="dialog" aria-modal="true" aria-label={props.title} className="card relative w-full max-w-md p-6 shadow-2xl">
        <h2 className="m-0 text-lg font-semibold">{props.title}</h2>
        <div className="mt-2 text-sm leading-relaxed text-ink-2">{props.text}</div>
        <div className="mt-5 flex justify-end gap-2.5">
          <button type="button" className="btn-secondary" onClick={props.onCancel}>
            Cancel
          </button>
          <button type="button" className={props.danger ? 'btn bg-offline-text text-white hover:bg-offline-fg' : 'btn-primary'} disabled={props.busy} onClick={props.onConfirm}>
            {props.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
