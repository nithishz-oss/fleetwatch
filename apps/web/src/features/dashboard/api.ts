import { useQuery } from '@tanstack/react-query';
import type { DashboardSummary, Paged, Status, VesselListItem } from '@fleet/contracts';
import { api } from '../../shared/api/client';
import { useLiveUpdates } from '../../shared/hooks/useLiveUpdates';

export function useDashboardSummary() {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({ queryKey: ['dashboard', 'summary'], queryFn: () => api.get<DashboardSummary>('/dashboard/summary'), refetchInterval });
}

/** First 10 rows of the fleet, problems first (the full list is on the Vessels page). */
export function useFleetTable(search: string, status: Status | '') {
  const { refetchInterval } = useLiveUpdates();
  const query = { search, status: status || undefined, sort: 'problems_first', pageSize: 10 };
  return useQuery({
    queryKey: ['vessels', 'list', 'dashboard', query],
    queryFn: () => api.get<Paged<VesselListItem>>('/vessels', query),
    refetchInterval,
  });
}
