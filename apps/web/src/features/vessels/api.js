import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../shared/api/client';
import { useLiveUpdates } from '../../shared/hooks/useLiveUpdates';

/** Paginated, filtered fleet list. Refreshes on the app's poll interval. */
export function useVessels(filters) {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({
    queryKey: ['vessels', 'list', filters],
    queryFn: () => api.get('/vessels', { ...filters }),
    refetchInterval,
  });
}

export function useVessel(id) {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({
    queryKey: ['vessels', 'detail', id],
    queryFn: () => api.get(`/vessels/${id}`),
    enabled: Boolean(id),
    refetchInterval,
    placeholderData: undefined,
  });
}

export function useVesselMetrics(id, from, to, linkId) {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({
    queryKey: ['vessels', 'metrics', id, from, to, linkId],
    queryFn: () => api.get(`/vessels/${id}/metrics`, { from, to, linkId }),
    refetchInterval,
  });
}

export function useVesselHistory(id, from, to) {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({
    queryKey: ['vessels', 'history', id, from, to],
    queryFn: () => api.get(`/vessels/${id}/history`, { from, to }),
    refetchInterval,
  });
}

/** Quality rules for the vessel form's "Quality rule" dropdown. */
export function useQualityRuleOptions() {
  return useQuery({
    queryKey: ['vessels', 'quality-rule-options'],
    queryFn: () => api.get('/quality-rules', { pageSize: 100 }),
    staleTime: 60_000,
  });
}

/** Counts for the quick-filter pills. */
export function useFleetSummary() {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({
    queryKey: ['dashboard', 'summary'],
    queryFn: () => api.get('/dashboard/summary'),
    refetchInterval,
  });
}

function useInvalidateVessels() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ['vessels'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };
}

export function useCreateVessel() {
  const invalidate = useInvalidateVessels();
  return useMutation({
    mutationFn: (input) => api.post('/vessels', input),
    onSuccess: invalidate,
  });
}

export function useUpdateVessel(id) {
  const invalidate = useInvalidateVessels();
  return useMutation({
    mutationFn: (input) => api.patch(`/vessels/${id}`, input),
    onSuccess: invalidate,
  });
}

export function useRetireVessel() {
  const invalidate = useInvalidateVessels();
  return useMutation({
    mutationFn: (id) => api.post(`/vessels/${id}/retire`),
    onSuccess: invalidate,
  });
}

/** "Same for all ships" settings (missed updates before Offline). */
export function useFleetSettings() {
  return useQuery({
    queryKey: ['vessels', 'fleet-settings'],
    queryFn: () => api.get('/settings'),
    staleTime: 60_000,
  });
}
