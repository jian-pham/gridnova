/** A recorded request of {@link mockFetch}. */
export interface MockRequest {
  url: string;
  method: string;
  headers: Headers;
  /** The body: parsed JSON when it is JSON, else the text. */
  body: unknown;
  /** The body as sent. */
  text: string;
  signal?: AbortSignal | null;
}

/** An answer: a status, a body (objects are sent as JSON) and headers. Throw to fail the network. */
export interface MockAnswer {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}

/**
 * A `fetch` that records each request and answers with `handler`, as a server would. No
 * network: nothing leaves the test.
 */
export function mockFetch(
  handler: (req: MockRequest, index: number) => MockAnswer | Promise<MockAnswer>,
) {
  const calls: MockRequest[] = [];
  const fetchFn = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const text = typeof init.body === 'string' ? init.body : '';
    let body: unknown = text || undefined;
    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      // not JSON
    }
    const req: MockRequest = {
      url: String(input),
      method: init.method ?? 'GET',
      headers: new Headers(init.headers),
      body,
      text,
      signal: init.signal,
    };
    calls.push(req);
    if (init.signal?.aborted) throw init.signal.reason;
    const a = await handler(req, calls.length - 1);
    const status = a.status ?? 200;
    const payload =
      a.body === undefined ? null : typeof a.body === 'string' ? a.body : JSON.stringify(a.body);
    const headers = new Headers(a.headers);
    if (a.body !== undefined && typeof a.body !== 'string' && !headers.has('Content-Type'))
      headers.set('Content-Type', 'application/json');
    return new Response(status === 204 ? null : payload, { status, headers });
  }) as typeof fetch;
  return { fetch: fetchFn, calls };
}

/** The decoded query options of a URL, by name. */
export function queryOf(url: string): Record<string, string> {
  const q = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
  const out: Record<string, string> = {};
  for (const pair of q.split('&').filter(Boolean)) {
    const i = pair.indexOf('=');
    out[decodeURIComponent(pair.slice(0, i))] = decodeURIComponent(
      pair.slice(i + 1).replace(/\+/g, ' '),
    );
  }
  return out;
}

/** A plain request object for `getRows`, with what a test does not set left empty. */
export function request(
  over: Partial<import('../../src').DataSourceParams> = {},
): import('../../src').DataSourceParams {
  return {
    startRow: 0,
    endRow: 100,
    sort: [],
    filter: {},
    quickFilter: '',
    groupBy: [],
    groupKeys: [],
    signal: new AbortController().signal,
    ...over,
  };
}
