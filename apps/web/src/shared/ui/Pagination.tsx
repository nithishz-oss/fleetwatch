import type { Paged } from '@fleet/contracts';
import type { ReactNode } from 'react';

function pageNumbers(current: number, total: number): (number | '…')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set([1, total, current - 1, current, current + 1].filter((p) => p >= 1 && p <= total));
  const sorted = [...pages].sort((a, b) => a - b);
  return sorted.flatMap((page, index) => (index > 0 && page - sorted[index - 1] > 1 ? ['…' as const, page] : [page]));
}

/** "Showing 1–25 of 50" plus page buttons. Used by every table. */
export function Pagination({ page, onPageChange, note }: { page: Paged<unknown>['page'] | undefined; onPageChange: (page: number) => void; note?: ReactNode }) {
  if (!page) return null;
  const first = page.totalItems === 0 ? 0 : (page.page - 1) * page.pageSize + 1;
  const last = Math.min(page.page * page.pageSize, page.totalItems);
  const buttonClass = 'h-9 min-w-[40px] rounded-md border border-line-input bg-white px-2 text-[13px] disabled:text-ink-4';
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-[13px] text-ink-2">
      <span>
        Showing {first}–{last} of {page.totalItems}
        {note}
      </span>
      {page.totalPages > 1 && (
        <nav aria-label="Pages" className="flex flex-wrap gap-1.5">
          <button type="button" className={buttonClass} disabled={page.page <= 1} onClick={() => onPageChange(page.page - 1)}>
            Prev
          </button>
          {pageNumbers(page.page, page.totalPages).map((item, index) =>
            item === '…' ? (
              <span key={`gap-${index}`} className="px-1.5 py-2 text-ink-3">…</span>
            ) : (
              <button
                key={item}
                type="button"
                aria-current={item === page.page ? 'page' : undefined}
                className={item === page.page ? 'h-9 min-w-[40px] rounded-md bg-primary px-2 text-[13px] font-semibold text-white' : buttonClass}
                onClick={() => onPageChange(item)}
              >
                {item}
              </button>
            ),
          )}
          <button type="button" className={buttonClass} disabled={page.page >= page.totalPages} onClick={() => onPageChange(page.page + 1)}>
            Next
          </button>
        </nav>
      )}
    </div>
  );
}
