import { useEffect, useState, useSyncExternalStore } from 'react';
import { findInstrument } from '../../shared/catalog';
import { EXCHANGES, MARKET_EXCHANGES, MARKETS, sessionState } from '../../shared/exchanges';
import type { BulkQuote, Listing, Market, StockSummary } from '../../shared/types';
import { fetchJson } from './api';
import { loadFunds } from './funds';

const OPEN_MS = 60_000;
const CLOSED_MS = 15 * 60_000;

interface MarketList<T> {
  items: T[];
  failed: string[];
}

export interface MarketState {
  stocks: StockSummary[];
  failed: Market[];
  pending: Market[];
  loading: boolean;
  error: boolean;
}

const lists = new Map<Market, Listing[]>();
const listRequests = new Map<Market, Promise<Listing[]>>();
const missingLists = new Set<Market>();

function loadMarketList(market: Market): Promise<Listing[]> {
  let request = listRequests.get(market);
  if (!request) {
    request = fetchJson<MarketList<Listing>>(`/api/universe?market=${market}`).then(
      (response) => {
        missingLists.delete(market);
        lists.set(market, response.items);
        return response.items;
      },
      () => {
        missingLists.add(market);
        listRequests.delete(market);
        return [];
      },
    );
    listRequests.set(market, request);
  }
  return request;
}

export function loadListings(): Promise<Listing[]> {
  return Promise.all([...MARKETS.map(loadMarketList), loadFunds().catch(() => [] as Listing[])]).then((parts) => {
    if (missingLists.size === MARKETS.length) throw new Error('No market list loaded');
    return parts.flat();
  });
}

export function quoteToSummary(listing: Listing, quote: BulkQuote): StockSummary {
  return {
    ...listing, ...quote, prevClose: quote.price - quote.change, open: null, high: null, low: null,
    pe: null, eps: null, dividend: null, dividendYield: null, avgVolume: null,
    high52: null, low52: null, return1Y: null, spark: [],
  };
}

export function quoteInterval(market: Market): number {
  const now = new Date();
  const sessions = MARKET_EXCHANGES[market].map((id) => sessionState(EXCHANGES[id], now));
  if (sessions.some((session) => session.isOpen)) return OPEN_MS;
  const untilOpen = Math.min(...sessions.map((session) => session.opensAt.getTime() - now.getTime()));
  return Math.max(OPEN_MS, Math.min(CLOSED_MS, untilOpen));
}

const RETRY_MS = 20_000;

let state: MarketState = { stocks: [], failed: [], pending: [...MARKETS], loading: true, error: false };
const quotes = new Map<Market, { at: number; items: BulkQuote[] }>();
const failed = new Set<Market>();
// Live quotes of the US shares after the 200 largest, which the main list only has from its day-old bulk copy.
const US_PARTS = ['2', '3'];
const usLive = new Map<string, BulkQuote[]>();
const timers = new Map<Market, ReturnType<typeof setTimeout>>();
const listeners = new Set<() => void>();

export function marketProgress(listed: Market[], quoted: Market[], broken: Market[]): { failed: Market[]; pending: Market[] } {
  return {
    failed: MARKETS.filter((market) => broken.includes(market)),
    pending: MARKETS.filter((market) => !broken.includes(market) && !(listed.includes(market) && quoted.includes(market))),
  };
}

function publishQuotes() {
  const stocks = MARKETS.flatMap((market) => {
    const items = [...(quotes.get(market)?.items ?? []), ...(market === 'us' ? [...usLive.values()].flat() : [])];
    const bySymbol = new Map(items.map((quote) => [quote.symbol, quote]));
    return (lists.get(market) ?? []).flatMap((listing) => {
      const quote = bySymbol.get(listing.symbol);
      return quote ? [quoteToSummary(listing, quote)] : [];
    });
  });
  const progress = marketProgress([...lists.keys()], [...quotes.keys()], [...failed, ...missingLists]);
  state = { stocks, ...progress, loading: progress.pending.length > 0, error: progress.pending.length === 0 && stocks.length === 0 };
  for (const listener of listeners) listener();
}

function refreshMarket(market: Market) {
  clearTimeout(timers.get(market));
  if (document.visibilityState === 'hidden') {
    timers.delete(market);
    return;
  }
  const quoted = fetchJson<MarketList<BulkQuote>>(`/api/quotes?market=${market}`).then(
    (list) => {
      quotes.set(market, { at: Date.now(), items: list.items });
      if (list.failed.length > 0) failed.add(market);
      else failed.delete(market);
    },
    () => failed.add(market),
  );
  // Keep the dated bulk quote if an additional live quote request fails.
  if (market === 'us') {
    for (const part of US_PARTS) {
      fetchJson<MarketList<BulkQuote>>(`/api/quotes?market=us&part=${part}`).then((list) => {
        usLive.set(part, list.items);
        if (lists.has('us')) publishQuotes();
      }, () => undefined);
    }
  }
  Promise.all([loadMarketList(market), quoted])
    .then(publishQuotes)
    .finally(() => {
      if (listeners.size === 0 || document.visibilityState === 'hidden') {
        timers.delete(market);
        return;
      }
      const missing = failed.has(market) || missingLists.has(market);
      timers.set(market, setTimeout(() => refreshMarket(market), missing ? RETRY_MS : quoteInterval(market)));
    });
}

function refreshVisibleMarkets() {
  if (document.visibilityState === 'hidden') return;
  const now = Date.now();
  for (const market of MARKETS) {
    const age = now - (quotes.get(market)?.at ?? 0);
    if (age >= quoteInterval(market) || !timers.has(market)) refreshMarket(market);
  }
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    document.addEventListener('visibilitychange', refreshVisibleMarkets);
    for (const market of MARKETS) refreshMarket(market);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    document.removeEventListener('visibilitychange', refreshVisibleMarkets);
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  };
}

export const marketName = (market: Market) => MARKET_EXCHANGES[market].map((id) => EXCHANGES[id].short).join(', ');

export function useMarket(): MarketState {
  return useSyncExternalStore(subscribe, () => state);
}

export const loadedStocks = () => state.stocks;

export function useListings(): Listing[] | null {
  const [listings, setAll] = useState<Listing[] | null>(null);
  useEffect(() => {
    let alive = true;
    loadListings().then((loaded) => alive && setAll(loaded), () => alive && setAll([]));
    return () => {
      alive = false;
    };
  }, []);
  return listings;
}

export function useInstrument(symbol: string): { listing: Listing | undefined; loading: boolean } {
  const known = findInstrument(symbol);
  const listings = useListings();
  if (known) return { listing: known, loading: false };
  return { listing: listings ? findInstrument(symbol, listings) : undefined, loading: listings === null };
}
