import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { EmailHistoryItem, EmailHistoryStats, NotificationKind, NotificationStatus, Paged } from '@fleet/contracts';
import { api } from '../../shared/api/client';
import { useLiveUpdates } from '../../shared/hooks/useLiveUpdates';

const KEY = ['email-history'];

export function useEmailHistory(filters: { page: number; status?: NotificationStatus; kind?: NotificationKind }) {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({
    queryKey: [...KEY, filters],
    queryFn: () => api.get<Paged<EmailHistoryItem>>('/email-history', { ...filters, pageSize: 25 }),
    refetchInterval,
  });
}

export function useEmailStats() {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({ queryKey: [...KEY, 'stats'], queryFn: () => api.get<EmailHistoryStats>('/email-history/stats'), refetchInterval });
}

export function useRetryEmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<void>(`/email-history/${id}/retry`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}
