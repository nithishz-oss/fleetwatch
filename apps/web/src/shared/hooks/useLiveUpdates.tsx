import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AlertCounts, SystemInfoDto } from '@fleet/contracts';
import { api } from '../api/client';
import { useToast } from '../ui/toast';
import { useOnlineStatus } from './useOnlineStatus';

export type ConnectionMode = 'live' | 'polling' | 'reconnecting';

interface LiveUpdatesState {
  mode: ConnectionMode;
  /** How often lists refresh (ms). Slower while live updates are connected. */
  refetchInterval: number;
  pollSeconds: number;
  lastUpdatedAt: number | null;
  isServerReachable: boolean;
  retryNow: () => void;
}

const LiveUpdatesContext = createContext<LiveUpdatesState>({
  mode: 'polling',
  refetchInterval: 30_000,
  pollSeconds: 30,
  lastUpdatedAt: null,
  isServerReachable: true,
  retryNow: () => undefined,
});

/** Opens the SSE stream when the server has live updates on; reports whether it is connected. */
function useEventStream(enabled: boolean): boolean {
  const queryClient = useQueryClient();
  const showToast = useToast();
  const [isConnected, setConnected] = useState(false);
  const hadDrop = useRef(false);
  useEffect(() => {
    if (!enabled) return;
    const source = new EventSource('/api/v1/events');
    source.onopen = () => {
      setConnected(true);
      if (hadDrop.current) {
        queryClient.invalidateQueries();
        showToast('Live updates are back · everything refreshed', 'success');
      }
    };
    source.onerror = () => {
      setConnected(false);
      hadDrop.current = true;
    };
    const refreshAll = () => queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'auth' });
    source.addEventListener('vessel_status_changed', refreshAll);
    source.addEventListener('alert_changed', refreshAll);
    source.addEventListener('reconnected', refreshAll);
    return () => source.close();
  }, [enabled, queryClient, showToast]);
  return isConnected;
}

export function LiveUpdatesProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const systemInfo = useQuery({ queryKey: ['system-info'], queryFn: () => api.get<SystemInfoDto>('/system/info'), refetchInterval: 60_000 });
  const pollSeconds = systemInfo.data?.pollIntervalSeconds ?? 30;
  const isLive = useEventStream(systemInfo.data?.realtimeEnabled ?? false);
  const refetchInterval = isLive ? Math.max(pollSeconds * 4, 120) * 1000 : pollSeconds * 1000;
  // The alert badge query doubles as the "can we reach the server?" heartbeat.
  const heartbeat = useQuery({
    queryKey: ['alerts', 'counts', 'open'],
    queryFn: () => api.get<AlertCounts>('/alerts/counts', { state: 'open' }),
    refetchInterval: pollSeconds * 1000,
    retry: 0,
  });
  const isServerReachable = !heartbeat.isError;
  const isOnline = useOnlineStatus();
  const value = useMemo<LiveUpdatesState>(
    () => ({
      mode: !isServerReachable || !isOnline ? 'reconnecting' : isLive ? 'live' : 'polling',
      refetchInterval,
      pollSeconds,
      lastUpdatedAt: heartbeat.dataUpdatedAt || null,
      isServerReachable,
      retryNow: () => queryClient.invalidateQueries(),
    }),
    [isServerReachable, isOnline, isLive, refetchInterval, pollSeconds, heartbeat.dataUpdatedAt, queryClient],
  );
  return <LiveUpdatesContext.Provider value={value}>{children}</LiveUpdatesContext.Provider>;
}

export const useLiveUpdates = () => useContext(LiveUpdatesContext);
