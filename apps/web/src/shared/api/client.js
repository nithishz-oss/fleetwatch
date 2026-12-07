/** Error thrown for any non-2xx response; `message` is always plain English from the API. */
export class ApiError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** Field → message map for showing errors next to form fields. */
  fieldErrors() {
    const errors = {};
    for (const detail of this.details) errors[detail.field] ??= detail.message; // first message per field wins
    return errors;
  }
}

export class NetworkError extends Error {
  constructor() {
    super("Can't reach the server. Check your connection and try again.");
  }
}

const REQUEST_TIMEOUT_MS = 20_000;

const listeners = new Set();

/** Lets the app react globally to 401 / 403 / 429 (redirect to sign in, show a toast). */
export function onApiError(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function buildUrl(path, query) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const search = params.toString();
  return `/api/v1${path}${search ? `?${search}` : ''}`;
}

async function toApiError(response) {
  const body = await response.json().catch(() => null);
  return new ApiError(
    response.status,
    body?.error.code ?? 'UNKNOWN',
    body?.error.message ?? 'Something went wrong. Please try again.',
    body?.error.details ?? [],
  );
}

async function request(method, path, options = {}) {
  let response;
  try {
    response = await fetch(buildUrl(path, options.query), {
      method,
      credentials: 'same-origin',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: options.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new NetworkError();
  }
  if ([502, 503, 504].includes(response.status)) throw new NetworkError();
  if (!response.ok) {
    const error = await toApiError(response);
    listeners.forEach((listener) => listener(error));
    throw error;
  }
  if (response.status === 204) return undefined;
  return await response.json();
}

export const api = {
  get: (path, query) => request('GET', path, { query }),
  post: (path, body) => request('POST', path, { body: body ?? {} }),
  patch: (path, body) => request('PATCH', path, { body }),
  delete: (path) => request('DELETE', path),
};
