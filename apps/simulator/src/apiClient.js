/** Talks to the API's ingestion endpoints with the shared ingest key. */
export function createApiClient(baseUrl, ingestKey) {
  async function request(path, init = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: { 'content-type': 'application/json', 'x-ingest-key': ingestKey, ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`${init.method ?? 'GET'} ${path} failed with ${response.status}`);
    return await response.json();
  }
  return {
    fetchLinks: () => request('/ingest/links'),
    fetchScenarios: () => request('/ingest/scenarios'),
    sendReports: (reports) =>
      request('/ingest/metrics', {
        method: 'POST',
        body: JSON.stringify({ reports }),
      }),
  };
}
