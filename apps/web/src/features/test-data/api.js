import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../shared/api/client';

const STATE_KEY = ['test-data', 'state'];
const PROBLEMS_KEY = ['test-data', 'problems'];

export function useSimulatorState() {
  return useQuery({ queryKey: STATE_KEY, queryFn: () => api.get('/test-data'), refetchInterval: 10_000 });
}

export function useRunningProblems() {
  return useQuery({ queryKey: PROBLEMS_KEY, queryFn: () => api.get('/test-data/problems'), refetchInterval: 10_000 });
}

export function useFleetForPicker() {
  return useQuery({
    queryKey: ['vessels', 'picker'],
    queryFn: () => api.get('/vessels', { pageSize: 100, sort: 'name' }),
    staleTime: 30_000,
  });
}

export function useSetRunning() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (running) => api.post(running ? '/test-data/start' : '/test-data/stop'),
    onSuccess: (state) => queryClient.setQueryData(STATE_KEY, state),
  });
}

export function useSetSpeed() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (speed) => api.patch('/test-data/speed', { speed }),
    onSuccess: (state) => queryClient.setQueryData(STATE_KEY, state),
  });
}

export function useStartProblem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input) => api.post('/test-data/problems', input),
    onSuccess: (problems) => queryClient.setQueryData(PROBLEMS_KEY, problems),
  });
}

export function useUndoProblem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id) => api.delete(`/test-data/problems/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: PROBLEMS_KEY }),
  });
}
