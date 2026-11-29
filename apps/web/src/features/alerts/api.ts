import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AlertCounts, AlertDetail, AlertListItem, AlertType, Paged } from '@fleet/contracts';
import { api } from '../../shared/api/client';
import { useLiveUpdates } from '../../shared/hooks/useLiveUpdates';

export interface AlertFilters {
  state: 'open' | 'closed';
  type?: AlertType;
  vesselId?: string;
  page?: number;
  pageSize?: number;
}

export function useAlerts(filters: AlertFilters) {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({
    queryKey: ['alerts', 'list', filters],
    queryFn: () => api.get<Paged<AlertListItem>>('/alerts', { ...filters }),
    refetchInterval,
  });
}

export function useAlertCounts(state: 'open' | 'closed', vesselId?: string) {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({
    queryKey: ['alerts', 'counts', state, vesselId ?? 'all'],
    queryFn: () => api.get<AlertCounts>('/alerts/counts', { state, vesselId }),
    refetchInterval,
  });
}

export function useAlert(alertId: string | null) {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({
    queryKey: ['alerts', 'detail', alertId],
    queryFn: () => api.get<AlertDetail>(`/alerts/${alertId}`),
    enabled: Boolean(alertId),
    refetchInterval,
    placeholderData: undefined,
  });
}

function useRefreshAlerts() {
  const queryClient = useQueryClient();
  return (detail: AlertDetail) => {
    queryClient.setQueryData(['alerts', 'detail', detail.id], detail);
    queryClient.invalidateQueries({ queryKey: ['alerts'] });
    queryClient.invalidateQueries({ queryKey: ['vessels'] });
  };
}

/** "I'm on it". */
export function useAcknowledgeAlert() {
  const refresh = useRefreshAlerts();
  return useMutation({ mutationFn: (alertId: string) => api.post<AlertDetail>(`/alerts/${alertId}/acknowledge`), onSuccess: refresh });
}

export function useAddAlertNote() {
  const refresh = useRefreshAlerts();
  return useMutation({
    mutationFn: (input: { alertId: string; body: string }) => api.post<AlertDetail>(`/alerts/${input.alertId}/notes`, { body: input.body }),
    onSuccess: refresh,
  });
}
