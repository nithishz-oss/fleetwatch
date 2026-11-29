import { NavLink } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { AlertCounts, UserDto } from '@fleet/contracts';
import { Icon, type IconName } from '../../shared/ui/Icon';
import { roleLabel } from '../../shared/wording';

interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  badge?: number;
}

function NavItemLink({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      onClick={onNavigate}
      className={({ isActive }) =>
        `flex min-h-[44px] items-center gap-3 rounded-lg px-3 text-sm font-medium no-underline ${isActive ? 'bg-primary text-white hover:text-white' : 'text-navy-text hover:bg-white/5 hover:text-white'}`
      }
    >
      <Icon name={item.icon} />
      <span className="flex-1">{item.label}</span>
      {item.badge ? (
        <span className="inline-flex h-5 min-w-[22px] items-center justify-center rounded-full bg-offline px-1.5 text-xs font-bold text-white">{item.badge}</span>
      ) : null}
    </NavLink>
  );
}

/** Left navigation. Admin section only for admins; Alert Rules is view-only for others. */
export function Sidebar({ user, onNavigate }: { user: UserDto; onNavigate?: () => void }) {
  const counts = useQuery<AlertCounts>({ queryKey: ['alerts', 'counts', 'open'], enabled: false });
  const main: NavItem[] = [
    { to: '/', label: 'Dashboard', icon: 'dashboard' },
    { to: '/vessels', label: 'Vessels', icon: 'vessels' },
    { to: '/alerts', label: 'Alerts', icon: 'alert', badge: counts.data?.open },
    { to: '/alert-rules', label: 'Alert Rules', icon: 'bell' },
  ];
  const admin: NavItem[] = [
    { to: '/admin/quality-rules', label: 'Quality Rules', icon: 'pulse' },
    { to: '/admin/users', label: 'Users', icon: 'users' },
    { to: '/admin/email-history', label: 'Email History', icon: 'mail' },
    { to: '/admin/settings', label: 'Settings', icon: 'sliders' },
    { to: '/admin/test-data', label: 'Test Data', icon: 'play' },
  ];
  return (
    <nav aria-label="Main" className="flex h-full min-h-screen flex-col gap-1 bg-navy px-3.5 py-5 text-navy-text">
      <div className="flex items-center gap-2.5 px-2.5 pb-5 pt-1">
        <Icon name="logo" size={28} className="text-[#5BA4F5]" />
        <div className="flex flex-col">
          <span className="text-[15px] font-bold text-white">FleetWatch</span>
          <span className="text-[11px] text-navy-muted">Connectivity monitor</span>
        </div>
      </div>
      {main.map((item) => (
        <NavItemLink key={item.to} item={item} onNavigate={onNavigate} />
      ))}
      {user.role === 'ADMIN' && (
        <div className="flex flex-col gap-1">
          <span className="px-3 pb-2 pt-5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#8EA3BA]">Admin</span>
          {admin.map((item) => (
            <NavItemLink key={item.to} item={item} onNavigate={onNavigate} />
          ))}
        </div>
      )}
      <div className="mt-auto border-t border-navy-line px-3 pt-4 text-xs text-navy-muted">
        Signed in as <strong className="text-white">{roleLabel(user.role)}</strong>
      </div>
    </nav>
  );
}
