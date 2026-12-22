/**
 * The one place that wraps `fetch`. Components, stores and API routes go through the typed services in this folder,
 * which sit on top of it. It handles JSON in and out, same-origin cookies, `keepalive`, error normalization and the
 * redirect to /login when the session has expired.
 */

export type FetchResult<T> = { status: number; ok: boolean; data: T };

export type FetchOptions = {
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
  /** Lets the request outlive the page (used when saving on tab close). */
  keepalive?: boolean;
  signal?: AbortSignal;
  /** Send the user to /login on a 401 (browser only; never on the login / signup pages). Default true. */
  redirectOn401?: boolean;
};

/** The request never got an answer (offline, DNS, TLS, aborted). HTTP error statuses are NOT thrown. */
export class NetworkError extends Error {
  constructor(message = 'Network error. Please try again.', public cause?: unknown) {
    super(message);
    this.name = 'NetworkError';
  }
}

const AUTH_PAGES = ['/login', '/signup'];

function withQuery(url: string, query?: FetchOptions['query']): string {
  if (!query) return url;
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined) qs.set(k, String(v));
  const s = qs.toString();
  return s ? `${url}${url.includes('?') ? '&' : '?'}${s}` : url;
}

/** Normalized request: resolves with `{ status, ok, data }` for any HTTP status; `data` is `{}` when the body isn't JSON. */
export async function request<T = any>(method: string, url: string, opts: FetchOptions = {}): Promise<FetchResult<T>> {
  const hasBody = opts.body !== undefined;
  let res: Response;
  try {
    res = await fetch(withQuery(url, opts.query), {
      method,
      headers: { ...(hasBody ? { 'Content-Type': 'application/json' } : {}), ...opts.headers },
      credentials: 'same-origin',
      body: hasBody ? JSON.stringify(opts.body) : undefined,
      keepalive: opts.keepalive,
      signal: opts.signal,
    });
  } catch (e) {
    throw new NetworkError(undefined, e);
  }
  const data = (await res.json().catch(() => ({}))) as T;
  if (
    res.status === 401 &&
    opts.redirectOn401 !== false &&
    typeof location !== 'undefined' &&
    !AUTH_PAGES.some((p) => location.pathname.startsWith(p))
  ) {
    location.href = '/login';
  }
  return { status: res.status, ok: res.ok, data };
}

export const fetchService = {
  request,
  get: <T = any>(url: string, opts?: Omit<FetchOptions, 'body'>) => request<T>('GET', url, opts),
  post: <T = any>(url: string, body?: unknown, opts?: Omit<FetchOptions, 'body'>) => request<T>('POST', url, { ...opts, body }),
  put: <T = any>(url: string, body?: unknown, opts?: Omit<FetchOptions, 'body'>) => request<T>('PUT', url, { ...opts, body }),
  delete: <T = any>(url: string, opts?: Omit<FetchOptions, 'body'>) => request<T>('DELETE', url, opts),
};
