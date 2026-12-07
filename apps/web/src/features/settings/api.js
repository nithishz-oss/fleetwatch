import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../shared/api/client';

export function useSettings() {
  return useQuery({ queryKey: ['settings'], queryFn: () => api.get('/settings') });
}

/** Same key as the live-updates provider uses, so both share one request. */
export function useSystemInfo() {
  return useQuery({ queryKey: ['system-info'], queryFn: () => api.get('/system/info'), refetchInterval: 30_000 });
}

export function useSaveSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (changes) => api.patch('/settings', changes),
    onSuccess: (saved) => {
      queryClient.setQueryData(['settings'], saved);
      queryClient.invalidateQueries({ queryKey: ['system-info'] });
      queryClient.invalidateQueries({ queryKey: ['vessels'] });
    },
  });
}
