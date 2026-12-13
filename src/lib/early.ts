import type { Market, Range } from '../../shared/types';

declare global {
  interface Window {
    // Requests started by index.html before the app's code loaded; fetchJson uses each once.
    early?: Map<string, Promise<Response>>;
  }
}

export interface EarlyConfig {
  markets: Market[];
  indexHistory: string;
  chartRanges: Range[];
  defaultRange: Range;
  pages: Record<string, string[]>;
}

// It runs inline in index.html (see vite.config.ts), so it must not use anything from outside it.
export function earlyPaths(pathname: string, search: string, { markets, indexHistory, chartRanges, defaultRange }: EarlyConfig): string[] {
  const lists = markets.map((market) => `/api/universe?market=${market}`);
  const quotes = markets.map((market) => `/api/quotes?market=${market}`);
  if (pathname === '/') return ['/api/indices', ...lists, ...quotes, indexHistory, '/api/fx', '/data/heatmap.json'];
  if (pathname === '/screener' || pathname === '/portfolio') return [...lists, ...quotes, '/api/fx', '/api/funds'];
  const stock = /^\/stock\/([^/]+)$/.exec(pathname);
  if (!stock) return [];
  const symbol = encodeURIComponent(decodeURIComponent(stock[1]));
  const requestedRange = new URLSearchParams(search).get('range');
  const range = chartRanges.find((option) => option === requestedRange) ?? defaultRange;
  return [`/api/detail?symbol=${symbol}`, `/api/history?symbol=${symbol}&range=${range}`, ...lists, ...quotes];
}

export const earlyModules = (pathname: string, { pages }: EarlyConfig): string[] => pages[pathname.split('/')[1]] ?? [];

// Also inline in index.html. Answers nobody has asked for after half a minute are dropped rather than shown late.
export function startEarly(paths: string[], modules: string[]) {
  for (const href of modules) document.head.append(Object.assign(document.createElement('link'), { rel: 'modulepreload', href }));
  const early = new Map(paths.map((path) => [path, fetch(path)]));
  for (const answer of early.values()) answer.catch(() => undefined);
  window.early = early;
  setTimeout(() => early.clear(), 30_000);
}
