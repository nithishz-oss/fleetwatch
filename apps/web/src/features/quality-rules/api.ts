import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Paged, QualityRuleDto, QualityRuleInput } from '@fleet/contracts';
import { api } from '../../shared/api/client';

const KEY = ['quality-rules'];

export function useQualityRules(page: number) {
  return useQuery({ queryKey: [...KEY, { page }], queryFn: () => api.get<Paged<QualityRuleDto>>('/quality-rules', { page, pageSize: 25 }) });
}

export function useSaveQualityRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, rule }: { id: string | null; rule: QualityRuleInput }) =>
      id ? api.patch<QualityRuleDto>(`/quality-rules/${id}`, rule) : api.post<QualityRuleDto>('/quality-rules', rule),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: KEY });
      queryClient.invalidateQueries({ queryKey: ['vessels'] });
    },
  });
}

export function useDeleteQualityRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/quality-rules/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}
