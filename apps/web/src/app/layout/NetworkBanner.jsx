import { useEffect, useRef, useState } from 'react';
import { useOnlineStatus } from '../../shared/hooks/useOnlineStatus';
import { Icon } from '../../shared/ui/Icon';

const BACK_ONLINE_MS = 4_000;

/** Shown on every page when this device loses its internet connection, and briefly when it comes back. */
export function NetworkBanner() {
  const isOnline = useOnlineStatus();
  const wasOffline = useRef(!isOnline);
  const [showBackOnline, setShowBackOnline] = useState(false);

  useEffect(() => {
    if (!isOnline) {
      wasOffline.current = true;
      setShowBackOnline(false);
      return;
    }
    if (!wasOffline.current) return;
    wasOffline.current = false;
    setShowBackOnline(true);
    const timer = setTimeout(() => setShowBackOnline(false), BACK_ONLINE_MS);
    return () => clearTimeout(timer);
  }, [isOnline]);

  if (!isOnline) {
    return (
      <div
        role="status"
        className="sticky top-0 z-[60] flex items-center gap-3 border-b border-[#F5D98B] bg-[#FFF8E6] px-4 py-2.5 text-[13px] text-[#7A3A06] sm:px-8"
      >
        <Icon name="wifiOff" size={18} className="text-[#B45309]" />
        <span>
          <strong>You're offline.</strong> Check your internet connection. The page will update when you're back online.
        </span>
      </div>
    );
  }
  if (showBackOnline) {
    return (
      <div
        role="status"
        className="sticky top-0 z-[60] flex items-center gap-3 border-b border-[#B7E4C7] bg-[#ECFAF1] px-4 py-2.5 text-[13px] text-[#166534] sm:px-8"
      >
        <Icon name="check" size={18} className="text-[#16A34A]" />
        <span>
          <strong>You're back online.</strong>
        </span>
      </div>
    );
  }
  return null;
}
