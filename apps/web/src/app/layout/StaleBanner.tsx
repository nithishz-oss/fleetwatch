import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { SystemInfoDto } from '@fleet/contracts';
import { formatTime } from '../../shared/format';
import { useLiveUpdates } from '../../shared/hooks/useLiveUpdates';
import { useOnlineStatus } from '../../shared/hooks/useOnlineStatus';
import { Icon } from '../../shared/ui/Icon';

/** Shown when the server is up but no ship has sent anything for a few minutes (statuses are paused). */
export function DataFeedBanner() {
  const systemInfo = useQuery<SystemInfoDto>({ queryKey: ['system-info'], enabled: false });
  if (!systemInfo.data?.dataFeedStalled) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 border-b border-[#F5D98B] bg-[#FFF8E6] px-4 py-2.5 text-[13px] text-[#7A3A06] sm:px-8">
      <Icon name="wifiOff" size={18} className="text-[#B45309]" />
      <span>
        <strong>No updates are arriving from any ship.</strong> This looks like a problem with our data feed, not the ships, so statuses are paused
        until updates arrive again.
      </span>
    </div>
  );
}

/** Yellow banner while the server is unreachable; data stays on screen. */
export function StaleBanner() {
  const { isServerReachable, lastUpdatedAt, pollSeconds, retryNow } = useLiveUpdates();
  const isOnline = useOnlineStatus();
  const [secondsLeft, setSecondsLeft] = useState(pollSeconds);
  useEffect(() => {
    if (isServerReachable) return;
    setSecondsLeft(pollSeconds);
    const timer = setInterval(() => setSecondsLeft((s) => (s <= 1 ? pollSeconds : s - 1)), 1000);
    return () => clearInterval(timer);
  }, [isServerReachable, pollSeconds]);
  // When this device is offline, the network banner already explains it.
  if (isServerReachable || !isOnline) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 border-b border-[#F5D98B] bg-[#FFF8E6] px-4 py-2.5 text-[13px] text-[#7A3A06] sm:px-8">
      <Icon name="wifiOff" size={18} className="text-[#B45309]" />
      <span>
        <strong>Can't reach the server.</strong> {lastUpdatedAt ? `Showing data from ${formatTime(new Date(lastUpdatedAt))}. ` : ''}Retrying in {secondsLeft}s…
      </span>
      <button type="button" onClick={retryNow} className="btn-secondary ml-auto h-8 px-3 text-[13px]">
        Retry now
      </button>
    </div>
  );
}
