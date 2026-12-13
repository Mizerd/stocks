import { brand } from '../src/config/brand';

interface CacheEntry {
  // Served as is until `fresh`, then served stale while one refresh runs, until `expires`.
  fresh: number;
  expires: number;
  value: Promise<unknown>;
  refreshing?: boolean;
}

const memory = new Map<string, CacheEntry>();
const MAX_ENTRIES = 400;

// How long past their freshness live prices may still be served while new ones load. Every quote
// carries its own time and freshness label, so a stale one is still shown truthfully.
export const LIVE_GRACE = 120;

export class UpstreamError extends Error {}

const background: Promise<unknown>[] = [];

// Edge-cache writes and stale-entry refreshes finish after the response has gone out; index.ts hands them to waitUntil.
export function takeBackgroundWork(): Promise<unknown>[] {
  return background.splice(0);
}

function keep(key: string, value: Promise<unknown>, ttlSeconds: number, graceSeconds: number): void {
  const now = Date.now();
  memory.set(key, { fresh: now + ttlSeconds * 1000, expires: now + (ttlSeconds + graceSeconds) * 1000, value });
  value.catch(() => memory.get(key)?.value === value && memory.delete(key));
  if (memory.size > MAX_ENTRIES) memory.delete(memory.keys().next().value!);
}

function refresh(key: string, entry: CacheEntry, ttlSeconds: number, graceSeconds: number, load: () => Promise<unknown>): void {
  if (entry.refreshing) return;
  entry.refreshing = true;
  background.push(load().then(
    (value) => keep(key, Promise.resolve(value), ttlSeconds, graceSeconds),
    () => (entry.refreshing = false),
  ));
}

export function memo<T>(key: string, ttlSeconds: number, load: () => Promise<T>, graceSeconds = 0, reload = load): Promise<T> {
  const cached = memory.get(key);
  const now = Date.now();
  if (cached && cached.expires > now) {
    if (cached.fresh <= now) refresh(key, cached, ttlSeconds, graceSeconds, reload);
    return cached.value as Promise<T>;
  }
  const value = load();
  keep(key, value, ttlSeconds, graceSeconds);
  return value;
}

export function edgeCache(): Cache | undefined {
  return typeof caches === 'undefined' ? undefined : (caches as unknown as { default: Cache }).default;
}

const cacheUrl = (key: string) => `https://cache.internal/${encodeURIComponent(key)}`;

// Keeps plain JSON data in this data centre's edge cache under a synthetic URL. Each cache call counts as a subrequest.
// Expires says until when the copy is fresh; the cache keeps it for the grace period after that.
export function edgeKeep(key: string, value: unknown, ttlSeconds: number, graceSeconds = 0): void {
  const edge = edgeCache();
  if (!edge) return;
  const headers = { 'Cache-Control': `max-age=${ttlSeconds + graceSeconds}`, Expires: new Date(Date.now() + ttlSeconds * 1000).toUTCString() };
  background.push(edge.put(cacheUrl(key), new Response(JSON.stringify(value), { headers })).catch(() => undefined));
}

function edgeMatch(key: string): Promise<Response | undefined> {
  return edgeCache()?.match(cacheUrl(key)).catch(() => undefined) ?? Promise.resolve(undefined);
}

export async function edgeRead<T>(key: string): Promise<T | null> {
  const cached = await edgeMatch(key);
  return cached ? (cached.json() as Promise<T>).catch(() => null) : null;
}

export function shared<T>(key: string, ttlSeconds: number, load: () => Promise<T>, graceSeconds = 0): Promise<T> {
  const loadAndKeep = async () => {
    const value = await load();
    edgeKeep(key, value, ttlSeconds, graceSeconds);
    return value;
  };
  const readEdge = async () => {
    const cached = await edgeMatch(key);
    if (!cached) return loadAndKeep();
    // Kept in memory only for as long as the edge copy had left.
    const entry = memory.get(key);
    if (entry) {
      const freshUntil = Date.parse(cached.headers.get('Expires') ?? '') || 0;
      entry.fresh = Math.min(entry.fresh, freshUntil);
      entry.expires = Math.min(entry.expires, freshUntil + graceSeconds * 1000);
      if (entry.fresh <= Date.now()) refresh(key, entry, ttlSeconds, graceSeconds, loadAndKeep);
    }
    return cached.json() as Promise<T>;
  };
  return memo(key, ttlSeconds, readEdge, graceSeconds, loadAndKeep);
}

export function cachedText(url: string, ttlSeconds: number, accept = 'application/json'): Promise<string> {
  return memo(`text:${url}`, ttlSeconds, () => fetchText(url, accept));
}

export function cachedJson(url: string, ttlSeconds: number): Promise<any> {
  return memo(`json:${url}`, ttlSeconds, async () => JSON.parse(await fetchText(url)));
}

export async function fetchBytes(url: string): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetchOnce(url, '*/*');
  return new Uint8Array(await response.arrayBuffer());
}

interface FetchOptions {
  accept?: string;
  form?: string;
  timeoutMs?: number;
}

async function fetchOnce(url: string, accept: string, options: FetchOptions = {}): Promise<Response> {
  const response = await fetch(url, {
    method: options.form ? 'POST' : 'GET',
    body: options.form,
    headers: {
      Accept: accept,
      // Wikimedia and other public APIs ask automated clients to say where they come from.
      // Nasdaq refuses a User-Agent that holds a full URL, so it names the site's host only.
      'User-Agent': `stocks-viewer/1.0 (+${brand.siteUrl.replace(/^https?:\/\//, '')})`,
      ...(options.form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
    },
    signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
  });
  if (!response.ok) throw new UpstreamError(`${new URL(url).hostname} answered ${response.status}`);
  return response;
}

export async function fetchText(url: string, accept = 'application/json', options: FetchOptions = {}): Promise<string> {
  try {
    return await (await fetchOnce(url, accept, options)).text();
  } catch (error) {
    if ((error as Error).name === 'TimeoutError') throw error;
    await new Promise((resolve) => setTimeout(resolve, 400));
    return (await fetchOnce(url, accept, options)).text();
  }
}

// "$1,234.50", "+0.19%", "DKK 272.35", "48,753,050" -> number. Empty, "--" and "N/A" -> null.
export function num(text: unknown): number | null {
  if (typeof text === 'number') return Number.isFinite(text) ? text : null;
  if (typeof text !== 'string') return null;
  const cleaned = text.replace(/[^0-9.+-]/g, '');
  if (!/[0-9]/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

export const isoDay = (date: Date) => date.toISOString().slice(0, 10);

export function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 3600 * 1000);
}
