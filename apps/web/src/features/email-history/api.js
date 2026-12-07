import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../shared/api/client';
import { useLiveUpdates } from '../../shared/hooks/useLiveUpdates';

const KEY = ['email-history'];

export function useEmailHistory(filters) {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({
    queryKey: [...KEY, filters],
    queryFn: () => api.get('/email-history', { ...filters, pageSize: 25 }),
    refetchInterval,
  });
}

export function useEmailStats() {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({ queryKey: [...KEY, 'stats'], queryFn: () => api.get('/email-history/stats'), refetchInterval });
}

export function useRetryEmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id) => api.post(`/email-history/${id}/retry`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}
