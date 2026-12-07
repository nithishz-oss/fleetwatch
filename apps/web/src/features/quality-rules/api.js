import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../shared/api/client';

const KEY = ['quality-rules'];

export function useQualityRules(page) {
  return useQuery({ queryKey: [...KEY, { page }], queryFn: () => api.get('/quality-rules', { page, pageSize: 25 }) });
}

export function useSaveQualityRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, rule }) => (id ? api.patch(`/quality-rules/${id}`, rule) : api.post('/quality-rules', rule)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: KEY });
      queryClient.invalidateQueries({ queryKey: ['vessels'] });
    },
  });
}

export function useDeleteQualityRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id) => api.delete(`/quality-rules/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}
