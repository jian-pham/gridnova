/* eslint-disable @typescript-eslint/no-explicit-any */
import type { AdapterOptions } from './types';

/** A request an adapter made that failed: the HTTP status (0 when none came) and the body read. */
export class AdapterError extends Error {
  readonly status: number;
  readonly body: unknown;
  constructor(message: string, status = 0, body?: unknown) {
    super(message);
    this.name = 'AdapterError';
    this.status = status;
    this.body = body;
  }
}

/** Fetch with the adapter's headers, and its retries for reads. */
export class Http {
  constructor(private readonly options: AdapterOptions<any>) {}

  private get fetchFn(): typeof fetch {
    const f = this.options.fetch ?? (globalThis.fetch as typeof fetch | undefined);
    if (!f) throw new Error('[gridnova] no fetch: pass `fetch` in the adapter options');
    return f;
  }

  /** The headers for a request: the adapter's, then the request's own. */
  async headers(own?: Record<string, string>): Promise<Headers> {
    const h = this.options.headers;
    const base = typeof h === 'function' ? await h() : h;
    const out = new Headers(base);
    for (const [k, v] of Object.entries(own ?? {})) out.set(k, v);
    return out;
  }

  /** Sends one request. `read` requests are tried again as `retry` says. */
  async send(
    url: string,
    init: RequestInit & { headers?: Record<string, string> },
    read = false,
  ): Promise<Response> {
    const retry = this.options.retry;
    const count = read ? (typeof retry === 'number' ? retry : (retry?.count ?? 0)) : 0;
    let wait = (typeof retry === 'object' ? retry.delay : undefined) ?? 300;
    const signal = init.signal ?? undefined;
    for (let attempt = 0; ; attempt++) {
      let res: Response | undefined;
      try {
        res = await this.fetchFn(url, { ...init, headers: await this.headers(init.headers) });
      } catch (error) {
        if (signal?.aborted || attempt >= count) throw error;
      }
      if (res && (res.ok || attempt >= count || !(res.status >= 500 || res.status === 429)))
        return res;
      await sleep(wait, signal);
      wait *= 2;
    }
  }

  /** Sends a read and gives its JSON; a status that is not OK throws an `AdapterError`. */
  async json(url: string, init: RequestInit & { headers?: Record<string, string> }): Promise<any> {
    const res = await this.send(url, init, true);
    const body = await readBody(res);
    if (!res.ok) throw new AdapterError(errorMessage(body) ?? httpText(res), res.status, body);
    return body;
  }
}

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const id = setTimeout(done, ms);
    function done() {
      signal?.removeEventListener('abort', abort);
      resolve();
    }
    function abort() {
      clearTimeout(id);
      reject(signal!.reason);
    }
    signal?.addEventListener('abort', abort, { once: true });
  });
}

/** The body as JSON when it is JSON, else as text (undefined when empty). */
export async function readBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** `500 Internal Server Error` */
export function httpText(res: { status: number; statusText?: string }): string {
  return `${res.status}${res.statusText ? ` ${res.statusText}` : ''}`;
}

/**
 * The message of an error body in the shapes servers use: OData (`error.message`), problem
 * details (`detail`, `title`), `message`, `error` as text, GraphQL `errors[0].message`, or
 * plain text.
 */
export function errorMessage(body: any): string | undefined {
  if (body == null) return undefined;
  if (typeof body === 'string') return body.trim().slice(0, 500) || undefined;
  if (typeof body !== 'object') return undefined;
  if (typeof body.error === 'string') return body.error;
  if (typeof body.error?.message === 'string') return body.error.message;
  if (typeof body.error?.message?.value === 'string') return body.error.message.value; // OData v2/v3
  if (typeof body.message === 'string') return body.message;
  if (typeof body.detail === 'string') return body.detail;
  if (Array.isArray(body.errors) && typeof body.errors[0]?.message === 'string')
    return body.errors[0].message;
  if (typeof body.title === 'string') return body.title;
  return undefined;
}
