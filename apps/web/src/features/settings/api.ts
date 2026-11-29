import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SettingsDto, SystemInfoDto } from '@fleet/contracts';
import { api } from '../../shared/api/client';

export function useSettings() {
  return useQuery({ queryKey: ['settings'], queryFn: () => api.get<SettingsDto>('/settings') });
}

/** Same key as the live-updates provider uses, so both share one request. */
export function useSystemInfo() {
  return useQuery({ queryKey: ['system-info'], queryFn: () => api.get<SystemInfoDto>('/system/info'), refetchInterval: 30_000 });
}

export function useSaveSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (changes: Partial<SettingsDto>) => api.patch<SettingsDto>('/settings', changes),
    onSuccess: (saved) => {
      queryClient.setQueryData(['settings'], saved);
      queryClient.invalidateQueries({ queryKey: ['system-info'] });
      queryClient.invalidateQueries({ queryKey: ['vessels'] });
    },
  });
}
