import type { IngestLink, IngestScenarios } from '@fleet/contracts';

export interface OutgoingReport {
  linkId: string;
  recordedAt: string;
  latencyMs: number;
  downloadMbps: number;
  uploadMbps: number;
  packetLossPct: number;
}

/** Talks to the API's ingestion endpoints with the shared ingest key. */
export function createApiClient(baseUrl: string, ingestKey: string) {
  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: { 'content-type': 'application/json', 'x-ingest-key': ingestKey, ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`${init.method ?? 'GET'} ${path} failed with ${response.status}`);
    return (await response.json()) as T;
  }
  return {
    fetchLinks: () => request<IngestLink[]>('/ingest/links'),
    fetchScenarios: () => request<IngestScenarios>('/ingest/scenarios'),
    sendReports: (reports: OutgoingReport[]) =>
      request<{ accepted: number; duplicates: number; rejected: unknown[] }>('/ingest/metrics', {
        method: 'POST',
        body: JSON.stringify({ reports }),
      }),
  };
}
