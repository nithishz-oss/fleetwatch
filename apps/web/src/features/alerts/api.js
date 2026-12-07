import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../shared/api/client';
import { useLiveUpdates } from '../../shared/hooks/useLiveUpdates';

export function useAlerts(filters) {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({
    queryKey: ['alerts', 'list', filters],
    queryFn: () => api.get('/alerts', { ...filters }),
    refetchInterval,
  });
}

export function useAlertCounts(state, vesselId) {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({
    queryKey: ['alerts', 'counts', state, vesselId ?? 'all'],
    queryFn: () => api.get('/alerts/counts', { state, vesselId }),
    refetchInterval,
  });
}

export function useAlert(alertId) {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({
    queryKey: ['alerts', 'detail', alertId],
    queryFn: () => api.get(`/alerts/${alertId}`),
    enabled: Boolean(alertId),
    refetchInterval,
    placeholderData: undefined,
  });
}

function useRefreshAlerts() {
  const queryClient = useQueryClient();
  return (detail) => {
    queryClient.setQueryData(['alerts', 'detail', detail.id], detail);
    queryClient.invalidateQueries({ queryKey: ['alerts'] });
    queryClient.invalidateQueries({ queryKey: ['vessels'] });
  };
}

/** "I'm on it". */
export function useAcknowledgeAlert() {
  const refresh = useRefreshAlerts();
  return useMutation({ mutationFn: (alertId) => api.post(`/alerts/${alertId}/acknowledge`), onSuccess: refresh });
}

/** Closes a system alert (one that is not about a vessel). */
export function useDismissAlert() {
  const refresh = useRefreshAlerts();
  return useMutation({ mutationFn: (alertId) => api.post(`/alerts/${alertId}/dismiss`), onSuccess: refresh });
}

export function useAddAlertNote() {
  const refresh = useRefreshAlerts();
  return useMutation({
    mutationFn: (input) => api.post(`/alerts/${input.alertId}/notes`, { body: input.body }),
    onSuccess: refresh,
  });
}
