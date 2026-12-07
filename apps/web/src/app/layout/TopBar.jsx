import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChangePasswordDialog } from '../../features/auth/ChangePasswordDialog';
import { api } from '../../shared/api/client';
import { formatClock, formatDuration, localZoneLabel, secondsSince } from '../../shared/format';
import { useSignOut } from '../../shared/hooks/useAuth';
import { useLiveUpdates } from '../../shared/hooks/useLiveUpdates';
import { useNow } from '../../shared/hooks/useNow';
import { Icon } from '../../shared/ui/Icon';
import { SeverityPill } from '../../shared/ui/StatusPill';
import { alertSubject, roleLabel } from '../../shared/wording';
import { GoToVessel } from './GoToVessel';

/** 🟢 Live · 🟡 Updating every 30s · 🔴 Reconnecting. */
export function ConnectionIndicator() {
  const { mode, pollSeconds, lastUpdatedAt } = useLiveUpdates();
  const style = {
    live: { box: 'bg-online-bg text-online-fg', dot: 'bg-online', text: 'Live' },
    polling: { box: 'bg-degraded-bg text-degraded-fg', dot: 'bg-degraded', text: `Updating every ${pollSeconds}s` },
    reconnecting: {
      box: 'bg-offline-bg text-offline-fg',
      dot: 'bg-offline',
      text: `Reconnecting${lastUpdatedAt ? ` · last updated ${formatClock(new Date(lastUpdatedAt))}` : ''}`,
    },
  }[mode];
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[13px] font-semibold ${style.box}`}
    >
      <span className={`h-2 w-2 rounded-full ${style.dot}`} aria-hidden="true" />
      <span className="hidden md:inline">{style.text}</span>
    </span>
  );
}

function useCloseOnOutsideClick(isOpen, close) {
  const ref = useRef(null);
  useEffect(() => {
    if (!isOpen) return;
    const onClick = (event) => ref.current && !ref.current.contains(event.target) && close();
    const onKey = (event) => event.key === 'Escape' && close();
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [isOpen, close]);
  return ref;
}

/** Bell with the open-alert count and the latest 5. */
function AlertsBell({ dark = false }) {
  const [isOpen, setOpen] = useState(false);
  const ref = useCloseOnOutsideClick(isOpen, () => setOpen(false));
  const now = useNow();
  const counts = useQuery({ queryKey: ['alerts', 'counts', 'open'], enabled: false });
  const latest = useQuery({
    queryKey: ['alerts', 'list', { state: 'open', pageSize: 5 }],
    queryFn: () => api.get('/alerts', { state: 'open', pageSize: 5 }),
    enabled: isOpen,
  });
  const count = counts.data?.open ?? 0;
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={`${count} active alerts`}
        aria-expanded={isOpen}
        onClick={() => setOpen((open) => !open)}
        className={`relative inline-flex h-11 w-11 items-center justify-center rounded-lg ${dark ? 'text-white' : 'text-ink hover:bg-page'}`}
      >
        <Icon name="bell" size={20} />
        {count > 0 && (
          <span className="absolute right-0.5 top-1 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-offline px-1 text-[11px] font-bold text-white">
            {count}
          </span>
        )}
      </button>
      {isOpen && (
        <div className="absolute right-0 top-12 z-40 w-[min(360px,calc(100vw-24px))] rounded-xl border border-line bg-white text-ink shadow-[0_12px_32px_rgba(15,27,45,.14)]">
          <div className="flex items-center justify-between border-b border-line-soft px-4 py-3">
            <strong className="text-sm">Active alerts</strong>
            <Link to="/alerts" onClick={() => setOpen(false)} className="text-[13px] font-semibold">
              View all {count}
            </Link>
          </div>
          {(latest.data?.data ?? []).map((alert) => (
            <Link
              key={alert.id}
              to={`/alerts?alert=${alert.id}`}
              onClick={() => setOpen(false)}
              className="flex items-center gap-3 border-b border-line-soft px-4 py-2.5 text-ink hover:bg-page"
            >
              <SeverityPill severity={alert.severity} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[13px] font-semibold">{alertSubject(alert)}</span>
                <span className="truncate text-xs text-ink-2">{alert.summary}</span>
              </span>
              <span className="font-mono text-xs">{formatDuration(secondsSince(alert.openedAt, now))}</span>
            </Link>
          ))}
          {latest.data && latest.data.data.length === 0 && (
            <p className="m-0 p-4 text-[13px] text-ink-3">No active alerts · all vessels healthy</p>
          )}
        </div>
      )}
    </div>
  );
}

function UserMenu({ user }) {
  const [isOpen, setOpen] = useState(false);
  const [isChangingPassword, setChangingPassword] = useState(false);
  const ref = useCloseOnOutsideClick(isOpen, () => setOpen(false));
  const signOut = useSignOut();
  const navigate = useNavigate();
  const initials = user.name
    .split(' ')
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setOpen((open) => !open)}
        className="flex min-h-[44px] items-center gap-2.5 px-2"
      >
        <span className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-full bg-primary text-[13px] font-bold text-white">
          {initials}
        </span>
        <span className="hidden flex-col items-start lg:flex">
          <span className="text-sm font-semibold">{user.name}</span>
          <span className="text-xs text-ink-3">
            {roleLabel(user.role)} · {localZoneLabel().split(' ')[0]}
          </span>
        </span>
        <Icon name="chevronDown" size={14} className="text-ink-3" />
      </button>
      {isOpen && (
        <div className="absolute right-0 top-12 z-40 w-64 rounded-xl border border-line bg-white p-2 shadow-[0_12px_32px_rgba(15,27,45,.14)]">
          <div className="px-3 py-2">
            <div className="text-sm font-semibold">{user.name}</div>
            <div className="text-xs text-ink-3">{user.email}</div>
            <div className="mt-2 flex items-center gap-2 text-xs text-ink-2">
              <span className="pill bg-primary-soft text-primary">{roleLabel(user.role)}</span>
              Times in {localZoneLabel()}
            </div>
          </div>
          <button
            type="button"
            className="btn-ghost w-full justify-start"
            onClick={() => {
              setOpen(false);
              setChangingPassword(true);
            }}
          >
            <Icon name="key" size={16} />
            Change password
          </button>
          <button
            type="button"
            className="btn-ghost w-full justify-start"
            onClick={() => signOut.mutate(undefined, { onSettled: () => navigate('/login') })}
          >
            <Icon name="logout" size={16} />
            Sign out
          </button>
        </div>
      )}
      <ChangePasswordDialog open={isChangingPassword} onClose={() => setChangingPassword(false)} />
    </div>
  );
}

export function TopBar({ user, onOpenMenu }) {
  return (
    <header className="sticky top-0 z-20 flex min-h-16 flex-wrap items-center gap-3 border-b border-line bg-white px-4 py-2.5 sm:gap-4 sm:px-8">
      <button
        type="button"
        aria-label="Open menu"
        onClick={onOpenMenu}
        className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink hover:bg-page lg:hidden"
      >
        <Icon name="menu" size={22} />
      </button>
      <GoToVessel />
      <div className="flex-1" />
      <ConnectionIndicator />
      <AlertsBell />
      <UserMenu user={user} />
    </header>
  );
}
