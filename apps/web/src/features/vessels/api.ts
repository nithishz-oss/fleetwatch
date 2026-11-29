import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateVesselInput,
  DashboardSummary,
  HistoryResponse,
  MetricsResponse,
  Paged,
  QualityRuleDto,
  SettingsDto,
  UpdateVesselInput,
  VesselDetail,
  VesselListItem,
} from '@fleet/contracts';
import { api } from '../../shared/api/client';
import { useLiveUpdates } from '../../shared/hooks/useLiveUpdates';

export interface VesselFilters {
  search?: string;
  status?: string;
  onBackup?: boolean;
  provider?: string;
  technology?: string;
  type?: string;
  includeDecommissioned?: boolean;
  sort?: string;
  page?: number;
  pageSize?: number;
}

/** Paginated, filtered fleet list. Refreshes on the app's poll interval. */
export function useVessels(filters: VesselFilters) {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({
    queryKey: ['vessels', 'list', filters],
    queryFn: () => api.get<Paged<VesselListItem>>('/vessels', { ...filters }),
    refetchInterval,
  });
}

export function useVessel(id: string | undefined) {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({
    queryKey: ['vessels', 'detail', id],
    queryFn: () => api.get<VesselDetail>(`/vessels/${id}`),
    enabled: Boolean(id),
    refetchInterval,
    placeholderData: undefined,
  });
}

export function useVesselMetrics(id: string, from: string, to: string, linkId?: string) {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({
    queryKey: ['vessels', 'metrics', id, from, to, linkId],
    queryFn: () => api.get<MetricsResponse>(`/vessels/${id}/metrics`, { from, to, linkId }),
    refetchInterval,
  });
}

export function useVesselHistory(id: string, from: string, to: string) {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({
    queryKey: ['vessels', 'history', id, from, to],
    queryFn: () => api.get<HistoryResponse>(`/vessels/${id}/history`, { from, to }),
    refetchInterval,
  });
}

/** Quality rules for the vessel form's "Quality rule" dropdown. */
export function useQualityRuleOptions() {
  return useQuery({
    queryKey: ['vessels', 'quality-rule-options'],
    queryFn: () => api.get<Paged<QualityRuleDto>>('/quality-rules', { pageSize: 100 }),
    staleTime: 60_000,
  });
}

/** Counts for the quick-filter pills. */
export function useFleetSummary() {
  const { refetchInterval } = useLiveUpdates();
  return useQuery({
    queryKey: ['dashboard', 'summary'],
    queryFn: () => api.get<DashboardSummary>('/dashboard/summary'),
    refetchInterval,
  });
}

function useInvalidateVessels() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ['vessels'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };
}

export function useCreateVessel() {
  const invalidate = useInvalidateVessels();
  return useMutation({
    mutationFn: (input: CreateVesselInput) => api.post<VesselDetail>('/vessels', input),
    onSuccess: invalidate,
  });
}

export function useUpdateVessel(id: string) {
  const invalidate = useInvalidateVessels();
  return useMutation({
    mutationFn: (input: UpdateVesselInput) => api.patch<VesselDetail>(`/vessels/${id}`, input),
    onSuccess: invalidate,
  });
}

export function useRetireVessel() {
  const invalidate = useInvalidateVessels();
  return useMutation({
    mutationFn: (id: string) => api.post<VesselDetail>(`/vessels/${id}/retire`),
    onSuccess: invalidate,
  });
}

/** "Same for all ships" settings (missed updates before Offline). */
export function useFleetSettings() {
  return useQuery({
    queryKey: ['vessels', 'fleet-settings'],
    queryFn: () => api.get<SettingsDto>('/settings'),
    staleTime: 60_000,
  });
}
