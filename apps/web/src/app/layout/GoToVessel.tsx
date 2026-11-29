import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { VesselSuggestion } from '@fleet/contracts';
import { api } from '../../shared/api/client';
import { useDebounced } from '../../shared/hooks/useDebounced';
import { Icon } from '../../shared/ui/Icon';
import { StatusDot } from '../../shared/ui/StatusPill';

const isTypingInField = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** Top-bar navigation search: opens a vessel's page. Never filters the current page. "/" focuses it. */
export function GoToVessel() {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [isOpen, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const query = useDebounced(text.trim(), 200);
  const suggestions = useQuery({
    queryKey: ['vessels', 'suggest', query],
    queryFn: () => api.get<VesselSuggestion[]>('/vessels/suggest', { q: query }),
    enabled: query.length > 0,
  });
  const items = query ? (suggestions.data ?? []) : [];

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === '/' && !isTypingInField(event.target)) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => setHighlighted(0), [query]);

  function openVessel(vessel: VesselSuggestion) {
    navigate(`/vessels/${vessel.id}`);
    setText('');
    setOpen(false);
    inputRef.current?.blur();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') setHighlighted((index) => Math.min(index + 1, items.length - 1));
    else if (event.key === 'ArrowUp') setHighlighted((index) => Math.max(index - 1, 0));
    else if (event.key === 'Enter' && items[highlighted]) openVessel(items[highlighted]);
    else if (event.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
    } else return;
    event.preventDefault();
  }

  return (
    <div className="relative max-w-[460px] flex-[1_1_300px]">
      <label className="flex h-10 items-center gap-2.5 rounded-lg border border-line-input bg-[#F8FAFC] pl-3 pr-2">
        <Icon name="arrowRight" size={16} className="text-ink-3" />
        <span className="hidden whitespace-nowrap text-[13px] font-semibold text-ink-2 sm:inline">Go to vessel</span>
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={isOpen && items.length > 0}
          aria-controls="go-to-vessel-list"
          aria-label="Go to vessel by name or IMO"
          placeholder="name or IMO…"
          value={text}
          maxLength={100}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 border-0 bg-transparent text-sm outline-none"
        />
        <kbd className="hidden h-[22px] min-w-[22px] items-center justify-center rounded border border-line-input bg-white px-1.5 font-mono text-xs text-ink-2 sm:inline-flex">/</kbd>
      </label>
      {isOpen && query && (
        <div id="go-to-vessel-list" role="listbox" aria-label="Vessel suggestions" className="absolute left-0 right-0 top-[46px] z-30 flex flex-col rounded-[10px] border border-line bg-white p-1.5 shadow-[0_12px_32px_rgba(15,27,45,.14)]">
          <span className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-3">Opens the vessel's page</span>
          {items.length === 0 && <span className="px-2.5 py-2 text-[13px] text-ink-3">{suggestions.isFetching ? 'Searching…' : 'No vessel matches'}</span>}
          {items.map((vessel, index) => (
            <button
              key={vessel.id}
              type="button"
              role="option"
              aria-selected={index === highlighted}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => openVessel(vessel)}
              onMouseEnter={() => setHighlighted(index)}
              className={`flex min-h-[44px] items-center gap-2.5 rounded-md px-2.5 text-left ${index === highlighted ? 'bg-primary-soft' : ''}`}
            >
              <StatusDot status={vessel.status} />
              <span className="flex-1 text-sm font-semibold">{vessel.name}</span>
              <span className="font-mono text-xs text-ink-3">{vessel.imo}</span>
              <span className={`text-xs font-semibold ${index === highlighted ? 'text-primary' : 'text-ink-3'}`}>Open →</span>
            </button>
          ))}
          <span className="px-2.5 pb-1 pt-2 text-xs text-ink-3">↑↓ to move · Enter to open · Esc to close</span>
        </div>
      )}
    </div>
  );
}
