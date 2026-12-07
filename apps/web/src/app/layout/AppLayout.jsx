import { useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useCurrentUser } from '../../shared/hooks/useAuth';
import { LiveUpdatesProvider } from '../../shared/hooks/useLiveUpdates';
import { Icon } from '../../shared/ui/Icon';
import { Sidebar } from './Sidebar';
import { DataFeedBanner, StaleBanner } from './StaleBanner';
import { TopBar } from './TopBar';

/** Signed-in shell: sidebar (a drawer on phones) + top bar + page. Redirects to sign-in with a return URL. */
export function AppLayout() {
  const me = useCurrentUser();
  const location = useLocation();
  const [isMenuOpen, setMenuOpen] = useState(false);
  if (me.isPending)
    return <div className="flex min-h-screen items-center justify-center text-sm text-ink-3">Loading…</div>;
  if (me.isError) return <ServerUnreachable onRetry={() => me.refetch()} isRetrying={me.isFetching} />;
  if (!me.data)
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return (
    <LiveUpdatesProvider>
      <div className="flex min-h-screen">
        <div className="hidden w-[240px] shrink-0 bg-navy lg:block">
          <div className="sticky top-0 h-screen overflow-y-auto">
            <Sidebar user={me.data} />
          </div>
        </div>
        {isMenuOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div className="relative w-[260px]">
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setMenuOpen(false)}
                className="absolute right-2 top-4 z-10 inline-flex h-10 w-10 items-center justify-center text-white"
              >
                <Icon name="close" />
              </button>
              <Sidebar user={me.data} onNavigate={() => setMenuOpen(false)} />
            </div>
            <button
              type="button"
              aria-label="Close menu"
              className="flex-1 bg-[#0F1B2D]/40"
              onClick={() => setMenuOpen(false)}
            />
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar user={me.data} onOpenMenu={() => setMenuOpen(true)} />
          <StaleBanner />
          <DataFeedBanner />
          <Outlet />
        </div>
      </div>
    </LiveUpdatesProvider>
  );
}

/** Shown when the app can't even check who is signed in (server down at first load). */
function ServerUnreachable({ onRetry, isRetrying }) {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="card flex max-w-md flex-col items-center gap-2 p-8 text-center">
        <Icon name="wifiOff" size={30} className="text-[#B45309]" />
        <h1 className="m-0 text-lg font-semibold">Can't reach the server</h1>
        <p className="m-0 text-sm text-ink-3">
          FleetWatch isn't responding right now. Check your connection, or try again in a moment.
        </p>
        <button type="button" className="btn-primary mt-2" onClick={onRetry} disabled={isRetrying}>
          {isRetrying ? 'Trying again…' : 'Try again'}
        </button>
      </div>
    </div>
  );
}

/** Admin-only pages: others see a plain message instead (the API refuses them too). */
export function RequireAdmin({ children }) {
  const me = useCurrentUser();
  if (me.data?.role !== 'ADMIN') {
    return (
      <main className="page-main">
        <div className="card p-8 text-center">
          <h1 className="m-0 text-xl font-semibold">Admins only</h1>
          <p className="mt-2 text-sm text-ink-3">
            You don't have permission to open this page. Ask an admin if you need access.
          </p>
        </div>
      </main>
    );
  }
  return children;
}
