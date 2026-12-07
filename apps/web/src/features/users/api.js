import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../shared/api/client';

const KEY = ['users'];

export function useUsers(page) {
  return useQuery({ queryKey: [...KEY, { page }], queryFn: () => api.get('/users', { page, pageSize: 25 }) });
}

export function useUpdateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, changes }) => api.patch(`/users/${id}`, changes),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

export function useCreateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input) => api.post('/users', input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}
