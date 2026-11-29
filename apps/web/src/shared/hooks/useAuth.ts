import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { roleCan, type Permission, type UserDto } from '@fleet/contracts';
import { ApiError, api } from '../api/client';

export const ME_KEY = ['auth', 'me'];

/** The signed-in user (null when signed out). */
export function useCurrentUser() {
  return useQuery<UserDto | null>({
    queryKey: ME_KEY,
    queryFn: async () => {
      try {
        return await api.get<UserDto>('/auth/me');
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 60_000,
    placeholderData: undefined,
    retry: 1,
  });
}

/** True when the signed-in user's role allows the action (buttons are hidden otherwise). */
export function useCan(permission: Permission): boolean {
  const { data } = useCurrentUser();
  return data ? roleCan(data.role, permission) : false;
}

export function useSignIn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; password: string }) => api.post<UserDto>('/auth/login', input),
    onSuccess: (user) => {
      queryClient.clear();
      queryClient.setQueryData(ME_KEY, user);
    },
  });
}

export function useSignOut() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<void>('/auth/logout'),
    onSettled: () => {
      queryClient.clear();
      queryClient.setQueryData(ME_KEY, null);
    },
  });
}
