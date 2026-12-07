import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../shared/api/client';

const RULES_KEY = ['alert-rules'];

export function useAlertRules(page) {
  return useQuery({
    queryKey: [...RULES_KEY, { page }],
    queryFn: () => api.get('/alert-rules', { page, pageSize: 25 }),
  });
}

export function useSaveAlertRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, rule }) => (id ? api.patch(`/alert-rules/${id}`, rule) : api.post('/alert-rules', rule)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: RULES_KEY }),
  });
}

export function useToggleAlertRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, enabled }) => api.patch(`/alert-rules/${id}`, { enabled }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: RULES_KEY }),
  });
}

export function useDeleteAlertRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id) => api.delete(`/alert-rules/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: RULES_KEY }),
  });
}

export function useSendTestEmail() {
  return useMutation({ mutationFn: (id) => api.post(`/alert-rules/${id}/test`) });
}

/** All vessels (fleet is small) — used to show names of picked ships. */
export function useVesselNames() {
  return useQuery({
    queryKey: ['vessels', 'names'],
    queryFn: () => api.get('/vessels', { pageSize: 100, sort: 'name' }),
    staleTime: 60_000,
  });
}

export function useVesselSearch(search) {
  return useQuery({
    queryKey: ['vessels', 'pick', search],
    queryFn: () => api.get('/vessels', { search, pageSize: 20, sort: 'name' }),
    enabled: search.length > 0,
  });
}
