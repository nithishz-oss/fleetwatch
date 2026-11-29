import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

type ToastKind = 'error' | 'success' | 'info';
interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

const ToastContext = createContext<(message: string, kind?: ToastKind) => void>(() => undefined);

const STYLES: Record<ToastKind, string> = {
  error: 'bg-offline-bg text-offline-fg border-[#F3C4C4]',
  success: 'bg-online-bg text-online-fg border-[#BBF7D0]',
  info: 'bg-white text-ink border-line',
};

/** Pop-up messages in the corner; they disappear after a few seconds. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const showToast = useCallback((message: string, kind: ToastKind = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current.filter((t) => t.message !== message), { id, kind, message }].slice(-4));
    setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 5000);
  }, []);
  return (
    <ToastContext.Provider value={showToast}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[min(380px,calc(100vw-32px))] flex-col gap-2">
        {toasts.map((toast) => (
          <div key={toast.id} role={toast.kind === 'error' ? 'alert' : 'status'} className={`pointer-events-auto rounded-lg border px-4 py-3 text-sm font-medium shadow-lg ${STYLES[toast.kind]}`}>
            {toast.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
