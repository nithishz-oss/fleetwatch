import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Paged, Role, UserDto } from '@fleet/contracts';
import { api } from '../../shared/api/client';

const KEY = ['users'];

export function useUsers(page: number) {
  return useQuery({ queryKey: [...KEY, { page }], queryFn: () => api.get<Paged<UserDto>>('/users', { page, pageSize: 25 }) });
}

export function useUpdateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: { role?: Role; isActive?: boolean } }) => api.patch<UserDto>(`/users/${id}`, changes),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

export function useCreateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; email: string; role: Role; password: string }) => api.post<UserDto>('/users', input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}
