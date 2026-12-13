import { useEffect, useState } from 'react';
import { EXCHANGES, sessionState } from '../../shared/exchanges';
import type { CompanyAbout, FxRates, History, NewsItem, Range, StockDetail, StockSummary, Upcoming } from '../../shared/types';

interface CachedRequest {
  time: number;
  promise: Promise<unknown>;
  data?: unknown;
  dataTime?: number;
}

const cache = new Map<string, CachedRequest>();
const FRESH_MS = 60_000;
const SHOW_EARLIER_MS = 15 * 60_000;

function requestOnce(path: string): Promise<Response> {
  const early = window.early?.get(path);
  window.early?.delete(path);
  return early ?? fetch(path);
}

export function fetchJson<T>(path: string): Promise<T> {
  const cached = cache.get(path);
  if (cached && Date.now() - cached.time < FRESH_MS) return cached.promise as Promise<T>;
  const promise = requestOnce(path).then(async (response) => {
    if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? `HTTP ${response.status}`);
    return response.json() as Promise<T>;
  });
  const entry: CachedRequest = { time: Date.now(), promise, data: cached?.data, dataTime: cached?.dataTime };
  cache.set(path, entry);
  promise.then(
    (data) => Object.assign(entry, { data, dataTime: entry.time }),
    () => cache.get(path) === entry && cache.delete(path),
  );
  return promise;
}

export function earlierJson<T>(path: string): T | undefined {
  const cached = cache.get(path);
  return cached?.dataTime !== undefined && Date.now() - cached.dataTime < SHOW_EARLIER_MS ? (cached.data as T) : undefined;
}

export interface ApiState<T> {
  data: T | undefined;
  error: Error | undefined;
  loading: boolean;
}

const CLOSED_MS = 15 * 60_000;
const anyExchangeOpen = () => Object.values(EXCHANGES).some((exchange) => sessionState(exchange, new Date()).isOpen);

function useLoader<T>(key: string | null, load: () => Promise<T>, refreshMs = 0, earlier?: T): ApiState<T> {
  const [state, setState] = useState<ApiState<T> & { key: string | null }>({
    key, data: undefined, error: undefined, loading: key !== null,
  });

  useEffect(() => {
    if (key === null) return;
    let alive = true;
    let lastRun = 0;
    const refresh = () => {
      lastRun = Date.now();
      load().then(
        (data) => alive && setState({ key, data, error: undefined, loading: false }),
        (error: Error) => alive && setState((old) => ({ key, data: old.key === key ? old.data : undefined, error, loading: false })),
      );
    };
    const refreshIfDue = () => {
      const wait = Math.max(refreshMs, anyExchangeOpen() ? 0 : CLOSED_MS);
      if (document.visibilityState === 'visible' && Date.now() - lastRun >= wait - 1000) refresh();
    };
    refresh();
    const timer = refreshMs ? setInterval(refreshIfDue, refreshMs) : undefined;
    if (refreshMs) document.addEventListener('visibilitychange', refreshIfDue);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfDue);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, refreshMs]);

  if (state.key !== key) return { data: earlier, error: undefined, loading: key !== null };
  return state.data === undefined && state.loading ? { ...state, data: earlier } : state;
}

export function useApi<T>(path: string | null, refreshMs = 0): ApiState<T> {
  return useLoader(path, () => fetchJson<T>(path!), refreshMs, path === null ? undefined : earlierJson<T>(path));
}

interface SummaryList {
  items: StockSummary[];
  failed: string[];
}

const HISTORY_MS = 15 * 60_000;
const SUMMARY_BATCH_SIZE = 6;

export function withHistory(stock: StockSummary, full: StockSummary | undefined): StockSummary {
  if (!full) return stock;
  const { pe, eps, dividend, dividendYield, avgVolume, high52, low52, return1Y, spark } = full;
  const merged = { ...stock, pe, eps, dividend, dividendYield, avgVolume, high52, low52, return1Y, spark, marketCap: stock.marketCap ?? full.marketCap };
  if (full.time <= stock.time) return merged;
  const { price, change, changePct, prevClose, open, high, low, volume, time, freshness } = full;
  return { ...merged, price, change, changePct, prevClose, open, high, low, volume, time, freshness };
}

const summaries = new Map<string, { at: number; summary: StockSummary | undefined }>();

// Separate requests let the edge cache reuse each symbol across different lists.
export function useSummaries(symbols: string[]): ReadonlyMap<string, StockSummary> {
  const [, setVersion] = useState(0);
  const key = symbols.join(',');
  useEffect(() => {
    let alive = true;
    const loadSummary = (symbol: string) =>
      fetchJson<SummaryList>(`/api/stocks?symbols=${encodeURIComponent(symbol)}`).then(
        (response) => summaries.set(symbol, { at: Date.now(), summary: response.items[0] }),
        () => summaries.delete(symbol),
      );
    const needsRefresh = (symbol: string) => Date.now() - (summaries.get(symbol)?.at ?? 0) > HISTORY_MS;
    const refresh = async () => {
      if (document.visibilityState === 'hidden') return;
      const dueSymbols = symbols.filter(needsRefresh);
      for (let i = 0; i < dueSymbols.length && alive; i += SUMMARY_BATCH_SIZE) {
        const batch = dueSymbols.slice(i, i + SUMMARY_BATCH_SIZE).filter(needsRefresh);
        // Marked before the answer arrives, so another component or re-render does not ask twice.
        for (const symbol of batch) summaries.set(symbol, { at: Date.now(), summary: summaries.get(symbol)?.summary });
        await Promise.all(batch.map(loadSummary));
        if (alive) setVersion((version) => version + 1);
      }
    };
    refresh();
    const timer = setInterval(refresh, FRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return new Map(symbols.flatMap((symbol) => {
    const summary = summaries.get(symbol)?.summary;
    return summary ? [[symbol, summary] as const] : [];
  }));
}

export function useIndices() {
  const state = useApi<SummaryList>('/api/indices', FRESH_MS);
  return { indices: state.data?.items ?? [], loading: state.loading, error: state.error };
}

export type HistoryResult = History | { unavailable: true };

export const isUnavailable = (history: HistoryResult | undefined): history is { unavailable: true } =>
  history !== undefined && 'unavailable' in history;

export const historyPath = (symbol: string, range: Range) =>
  `/api/history?symbol=${encodeURIComponent(symbol)}&range=${range}`;

export function useHistory(symbol: string | null, range: Range) {
  return useApi<HistoryResult>(symbol ? historyPath(symbol, range) : null, range === '1D' ? 120_000 : 0);
}

const available = (history: HistoryResult | undefined) => (history && !isUnavailable(history) ? history : undefined);

// Histories of several symbols at once, in the order given. Failed ones come back undefined.
export function useHistories(symbols: string[], range: Range) {
  const paths = symbols.map((symbol) => historyPath(symbol, range));
  const earlier = paths.map((path) => earlierJson<HistoryResult>(path));
  return useLoader(
    `${symbols.join(',')}|${range}`,
    () => Promise.all(paths.map((path) => fetchJson<HistoryResult>(path).then(available, () => undefined))),
    range === '1D' && symbols.length ? 120_000 : 0,
    earlier.every(Boolean) ? earlier.map(available) : undefined,
  );
}

export const detailPath = (symbol: string) => `/api/detail?symbol=${encodeURIComponent(symbol)}`;

export function useDetail(symbol: string) {
  return useApi<StockDetail>(detailPath(symbol), FRESH_MS);
}

export const CHART_RANGES: Range[] = ['1D', '5D', '1M', '6M', '1Y', '5Y'];
export const DEFAULT_RANGE: Range = '1D';

export const chartRange = (params: URLSearchParams): Range => CHART_RANGES.find((option) => option === params.get('range')) ?? DEFAULT_RANGE;

export function prefetchStock(symbol: string, range = DEFAULT_RANGE): Promise<unknown> {
  return Promise.all([fetchJson(detailPath(symbol)), fetchJson(historyPath(symbol, range))]).catch(() => undefined);
}

export const upcomingPath = (symbol: string) => `/api/upcoming?symbol=${encodeURIComponent(symbol)}`;

export function useUpcoming(symbol: string) {
  return useApi<Upcoming>(upcomingPath(symbol));
}

export type AboutResult = CompanyAbout | { unavailable: true };

export const aboutPath = (symbol: string, lang: 'lt' | 'en') => `/api/about?symbol=${encodeURIComponent(symbol)}&lang=${lang}`;

export function useAbout(symbol: string, lang: 'lt' | 'en') {
  return useApi<AboutResult>(aboutPath(symbol, lang));
}

export function useNews(lang: 'lt' | 'en') {
  return useApi<NewsItem[]>(`/api/news?lang=${lang}`, 5 * FRESH_MS);
}

export function useFx() {
  return useApi<FxRates>('/api/fx');
}

export function toEur(amount: number, currency: string, fx: FxRates | undefined): number | null {
  const rate = fx?.perEur[currency];
  return rate ? amount / rate : null;
}
