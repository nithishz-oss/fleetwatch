import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AlertRuleDto, AlertRuleInput, Paged, VesselListItem } from '@fleet/contracts';
import { api } from '../../shared/api/client';

const RULES_KEY = ['alert-rules'];

export function useAlertRules(page: number) {
  return useQuery({
    queryKey: [...RULES_KEY, { page }],
    queryFn: () => api.get<Paged<AlertRuleDto>>('/alert-rules', { page, pageSize: 25 }),
  });
}

export function useSaveAlertRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, rule }: { id: string | null; rule: AlertRuleInput }) =>
      id ? api.patch<AlertRuleDto>(`/alert-rules/${id}`, rule) : api.post<AlertRuleDto>('/alert-rules', rule),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: RULES_KEY }),
  });
}

export function useToggleAlertRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => api.patch<AlertRuleDto>(`/alert-rules/${id}`, { enabled }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: RULES_KEY }),
  });
}

export function useDeleteAlertRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/alert-rules/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: RULES_KEY }),
  });
}

export function useSendTestEmail() {
  return useMutation({ mutationFn: (id: string) => api.post<{ queued: number }>(`/alert-rules/${id}/test`) });
}

/** All vessels (fleet is small) — used to show names of picked ships. */
export function useVesselNames() {
  return useQuery({
    queryKey: ['vessels', 'names'],
    queryFn: () => api.get<Paged<VesselListItem>>('/vessels', { pageSize: 100, sort: 'name' }),
    staleTime: 60_000,
  });
}

export function useVesselSearch(search: string) {
  return useQuery({
    queryKey: ['vessels', 'pick', search],
    queryFn: () => api.get<Paged<VesselListItem>>('/vessels', { search, pageSize: 20, sort: 'name' }),
    enabled: search.length > 0,
  });
}
