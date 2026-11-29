import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Paged, Scenario, ScenarioDto, SimulatorStateDto, VesselListItem } from '@fleet/contracts';
import { api } from '../../shared/api/client';

const STATE_KEY = ['test-data', 'state'];
const PROBLEMS_KEY = ['test-data', 'problems'];

export function useSimulatorState() {
  return useQuery({ queryKey: STATE_KEY, queryFn: () => api.get<SimulatorStateDto>('/test-data'), refetchInterval: 10_000 });
}

export function useRunningProblems() {
  return useQuery({ queryKey: PROBLEMS_KEY, queryFn: () => api.get<ScenarioDto[]>('/test-data/problems'), refetchInterval: 10_000 });
}

export function useFleetForPicker() {
  return useQuery({
    queryKey: ['vessels', 'picker'],
    queryFn: () => api.get<Paged<VesselListItem>>('/vessels', { pageSize: 100, sort: 'name' }),
    staleTime: 30_000,
  });
}

export function useSetRunning() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (running: boolean) => api.post<SimulatorStateDto>(running ? '/test-data/start' : '/test-data/stop'),
    onSuccess: (state) => queryClient.setQueryData(STATE_KEY, state),
  });
}

export function useSetSpeed() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (speed: number) => api.patch<SimulatorStateDto>('/test-data/speed', { speed }),
    onSuccess: (state) => queryClient.setQueryData(STATE_KEY, state),
  });
}

export function useStartProblem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { vesselId: string; scenario: Scenario; durationMinutes: number | null }) => api.post<ScenarioDto[]>('/test-data/problems', input),
    onSuccess: (problems) => queryClient.setQueryData(PROBLEMS_KEY, problems),
  });
}

export function useUndoProblem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/test-data/problems/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: PROBLEMS_KEY }),
  });
}
