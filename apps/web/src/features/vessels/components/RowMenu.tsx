import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../../shared/ui/Icon';

/** ⋮ menu on a vessel row (admins): Edit, Retire vessel. */
export function RowMenu({ vessel, onRetire }: { vessel: { id: string; name: string }; onRetire: () => void }) {
  const [isOpen, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    const close = (event: MouseEvent) => ref.current && !ref.current.contains(event.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [isOpen]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={`Actions for ${vessel.name}: Edit, Retire`}
        aria-expanded={isOpen}
        onClick={() => setOpen((open) => !open)}
        className="inline-flex h-9 w-9 items-center justify-center rounded-md text-ink-2 hover:bg-page"
      >
        <Icon name="dots" size={16} />
      </button>
      {isOpen && (
        <div className="absolute right-0 top-10 z-20 flex w-40 flex-col rounded-lg border border-line bg-white p-1 text-left shadow-lg">
          <Link to={`/vessels/${vessel.id}/edit`} className="rounded-md px-3 py-2 text-[13px] font-medium text-ink hover:bg-page">
            Edit
          </Link>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onRetire();
            }}
            className="rounded-md px-3 py-2 text-left text-[13px] font-medium text-offline-text hover:bg-offline-bg"
          >
            Retire vessel
          </button>
        </div>
      )}
    </div>
  );
}
