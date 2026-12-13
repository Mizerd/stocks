import { findInstrument, isFundSymbol, isSymbolShaped, STOCKS } from '../shared/catalog';
import { EXCHANGES, lastSessionTime, latestSession, MARKET_EXCHANGES } from '../shared/exchanges';
import type { BulkQuote, ExchangeId, Instrument, Market, Sector } from '../shared/types';
import { findFund } from './funds';
import { memo, shared } from './http';
import { summary } from './market';
import { balticShareList, quoteTime } from './providers/baltic';
import { euronextList, LIST_MICS, liveQuote } from './providers/euronext';
import { usScreener, usWatchlist, type ScreenerRow, type WatchlistRow } from './providers/nasdaq';
import { nordicScreener, type NordicMarket } from './providers/nordic';

export interface Listed {
  inst: Instrument;
  quote: BulkQuote | null;
}

interface Source {
  id: string;
  market: Market;
  // Symbol endings this source covers; '' is a bare US ticker.
  suffixes: string[];
  load(): Promise<Listed[]>;
  // The instruments alone, where they come cheaper than with prices.
  instruments?(): Promise<Instrument[]>;
}

// The sources' own sector names (Nasdaq US, Nasdaq Nordic and Nasdaq Baltic use the same words).
const SECTORS: Record<string, Sector> = {
  Technology: 'T', Telecommunications: 'C', 'Consumer Discretionary': 'D', 'Consumer Staples': 'S',
  Finance: 'F', Financials: 'F', Energy: 'E', 'Health Care': 'H', Utilities: 'U', Industrials: 'I',
  'Basic Materials': 'M', 'Real Estate': 'R',
};

// Nasdaq US files pipelines, waste collectors and network-equipment makers under Utilities.
const US_INDUSTRIES: Record<string, Sector> = {
  'Oil/Gas Transmission': 'E', 'Oil & Gas Production': 'E', 'Environmental Services': 'I', 'Telecommunications Equipment': 'C',
};

// Pipeline operators share the "Natural Gas Distribution" label with real gas utilities, so they are named here.
const US_MIDSTREAM = new Set(['DINO', 'DTM', 'ENB', 'EPD', 'ET', 'KMI', 'MPLX', 'OKE', 'PAA', 'TRGP', 'TRP', 'WES', 'WMB']);

export const toSector = (name: string, industry = '', ticker = ''): Sector | undefined =>
  US_MIDSTREAM.has(ticker) ? 'E' : US_INDUSTRIES[industry] ?? SECTORS[name.trim()];

export const tickerSymbol = (ticker: string, suffix: string) => ticker.trim().replace(/[\s/.]+/g, '-') + suffix;

const curated = new Map(STOCKS.map((instrument) => [`${instrument.provider}:${instrument.providerId}`, instrument]));

const known = (instrument: Instrument) => curated.get(`${instrument.provider}:${instrument.providerId}`) ?? instrument;

function listed(instrument: Instrument, quote: Omit<BulkQuote, 'symbol'> | null): Listed {
  const entry = known(instrument);
  return { inst: entry, quote: quote && { symbol: entry.symbol, ...quote } };
}

// The screener lists a session's closing prices, but publishes them some time after the close.
// A share quoted both ways shows which session the list holds: if its listed price is the live
// quote's previous close, the list is a session behind the live quote.
function screenerClose(listed: ScreenerRow | undefined, live: WatchlistRow | undefined): string {
  const nyse = EXCHANGES.XNYS;
  const now = new Date();
  // Without a live quote to compare with: during a session the list still holds the one before it.
  if (!listed || !live) {
    const session = latestSession(nyse, now);
    return (session.closes > now ? lastSessionTime(nyse, new Date(session.opens.getTime() - 60000)) : session.closes).toISOString();
  }
  const behind = Math.abs(listed.price - (live.price - live.change)) < 1e-6;
  if (!behind) return live.time;
  const liveSession = latestSession(nyse, new Date(live.time));
  return lastSessionTime(nyse, new Date(liveSession.opens.getTime() - 60000)).toISOString();
}

// Live quotes for this many US shares, the catalogue's and then the largest: 20 per call.
const US_LIVE = 200;
// The rest come in two more requests of their own, since one call may fetch at most 50 things:
// the bulk list is a day behind after the close and over weekends, so every share needs its live quote.
const US_PARTS: Record<string, [number, number]> = { '2': [US_LIVE, 500], '3': [500, Infinity] };
export const isUsPart = (part: string) => part in US_PARTS;

export interface UsRow {
  exchange: ExchangeId;
  row: ScreenerRow;
  id: string;
}

async function usRows(): Promise<UsRow[]> {
  const lists = await Promise.all((['XNAS', 'XNYS'] as const).map(async (exchange) => ({ exchange, rows: await usScreener(exchange) })));
  return lists.flatMap(({ exchange, rows }) => rows.map((row) => ({ exchange, row, id: row.ticker.replace('/', '.') })));
}

const usInstrument = ({ exchange, row, id }: UsRow): Instrument => ({
  symbol: tickerSymbol(row.ticker, ''), name: row.name, kind: 'stock', exchange, currency: 'USD', region: 'US',
  sector: toSector(row.sector, row.industry, row.ticker), provider: 'nasdaq', providerId: id,
});

const nasdaqCatalogue = new Set(STOCKS.filter((stock) => stock.provider === 'nasdaq').map((stock) => stock.providerId));

export function usLiveOrder(rows: UsRow[]): string[] {
  return rows
    .map(({ id, row }) => ({ id, listed: Number(nasdaqCatalogue.has(id)), cap: row.marketCap ?? 0 }))
    .sort((a, b) => b.listed - a.listed || b.cap - a.cap)
    .map((row) => row.id);
}

const usLiveQuote = (listing: UsRow, quote: WatchlistRow): Omit<BulkQuote, 'symbol'> => ({
  price: quote.price, change: quote.change, changePct: quote.changePct, volume: quote.volume, marketCap: listing.row.marketCap, time: quote.time, freshness: 'realtime',
});

export function usMoreQuotes(part: string): Promise<{ items: BulkQuote[]; failed: string[] }> {
  const [from, to] = US_PARTS[part];
  return memo(`source:US:${part}`, 60, async () => {
    const rows = await usRows();
    const byId = new Map(rows.map((listing) => [listing.id, listing]));
    try {
      const live = await usWatchlist(usLiveOrder(rows).slice(from, to));
      const items = live.flatMap((quote) => {
        const row = byId.get(quote.ticker);
        return row ? [{ symbol: known(usInstrument(row)).symbol, ...usLiveQuote(row, quote) }] : [];
      });
      return { items, failed: [] };
    } catch {
      return { items: [], failed: ['US'] };
    }
  });
}

const usSource: Source = {
  id: 'US',
  market: 'us',
  suffixes: [''],
  async instruments() {
    return (await usRows()).map((listing) => known(usInstrument(listing)));
  },
  async load() {
    const rows = await usRows();
    const live = new Map((await usWatchlist(usLiveOrder(rows).slice(0, US_LIVE)).catch(() => [])).map((quote) => [quote.ticker, quote]));
    const reference = rows.find((listing) => live.get(listing.id)?.change);
    const closeTime = screenerClose(reference?.row, reference && live.get(reference.id));
    return rows.map((listing) => {
      const { row } = listing;
      const quote = live.get(listing.id);
      return listed(
        usInstrument(listing),
        quote
          ? usLiveQuote(listing, quote)
          : { price: row.price, change: row.change, changePct: row.changePct, volume: row.volume, marketCap: row.marketCap, time: closeTime, freshness: 'eod' },
      );
    });
  },
};

const NORDIC: Record<NordicMarket, { exchange: ExchangeId; suffix: string }> = {
  HEL: { exchange: 'XHEL', suffix: '.HE' },
  CPH: { exchange: 'XCSE', suffix: '.CO' },
  STO: { exchange: 'XSTO', suffix: '.ST' },
};

function nordicSource(market: NordicMarket): Source {
  const { exchange, suffix } = NORDIC[market];
  return {
    id: market,
    market: 'nordic',
    suffixes: [suffix],
    async load() {
      const { fetched, rows } = await nordicScreener(market);
      const time = lastSessionTime(EXCHANGES[exchange], new Date(fetched)).toISOString();
      return rows.map((row) =>
        listed(
          {
            symbol: tickerSymbol(row.ticker, suffix), name: row.name, kind: 'stock', exchange, currency: row.currency, region: 'EU',
            sector: toSector(row.sector), provider: 'nordic', providerId: row.orderbookId, isin: row.isin,
          },
          row.price === null
            ? null
            : { price: row.price, change: row.change ?? 0, changePct: row.changePct ?? 0, volume: row.volume, marketCap: null, time, freshness: 'delayed' },
        ),
      );
    },
  };
}

const BALTIC: Record<string, { exchange: ExchangeId; suffix: string }> = {
  VLN: { exchange: 'XLIT', suffix: '.VS' },
  RIG: { exchange: 'XRIS', suffix: '.RG' },
  TLN: { exchange: 'XTAL', suffix: '.TL' },
};

const balticSource: Source = {
  id: 'baltic',
  market: 'baltic',
  suffixes: ['.VS', '.RG', '.TL'],
  async load() {
    const list = await balticShareList();
    const times = new Map(Object.values(BALTIC).map(({ exchange }) => [exchange, quoteTime(list.asOf, EXCHANGES[exchange])]));
    return Object.values(list.rows).flatMap((row) => {
      const home = BALTIC[row.home];
      if (!home) return [];
      // A share without a trade today still shows its last price, with no change; volume 0 tells it from one
      // that traded unchanged.
      const quote = row.last === null ? null : {
        price: row.last, change: row.change ?? 0, changePct: row.changePct ?? 0, volume: row.volume || 0, marketCap: null,
        time: times.get(home.exchange)!, freshness: 'delayed' as const,
      };
      return [listed(
        {
          symbol: tickerSymbol(row.ticker, home.suffix), name: row.name, kind: 'stock', exchange: home.exchange, currency: 'EUR',
          region: 'BAL', sector: toSector(row.industry), provider: 'baltic', providerId: row.isin,
        },
        quote,
      )];
    });
  },
};

// Euronext's bulk list has no sectors, so only catalogue stocks are covered; it supplies their prices.
const euronextStocks = STOCKS.filter((stock) => stock.provider === 'euronext');

const euronextSource: Source = {
  id: 'euronext',
  market: 'euronext',
  suffixes: [],
  async load() {
    const mic = (instrument: Instrument) => instrument.providerId.split('-')[1];
    // Lines outside the live lists (SAP's EuroTLX line) are quoted from their end-of-day file, fetched alongside.
    const endOfDay = new Map(euronextStocks.filter((instrument) => !LIST_MICS.includes(mic(instrument))).map((instrument) => [instrument.symbol, summary(instrument).catch(() => null)]));
    const lists = new Map(await Promise.all(LIST_MICS.map(async (id) => [id, await euronextList(id).catch(() => null)] as const)));
    if ([...lists.values()].every((list) => list === null)) throw new Error('Euronext lists are unavailable');
    return Promise.all(
      euronextStocks.map(async (instrument): Promise<Listed> => {
        if (lists.has(mic(instrument))) {
          const row = lists.get(mic(instrument))?.[instrument.providerId];
          return listed(instrument, row ? { ...liveQuote(row), volume: null, marketCap: null, time: row.time, freshness: 'delayed' } : null);
        }
        const stock = await endOfDay.get(instrument.symbol)!;
        return listed(instrument, stock && { price: stock.price, change: stock.change, changePct: stock.changePct, volume: stock.volume, marketCap: null, time: stock.time, freshness: stock.freshness });
      }),
    );
  },
};

const SOURCES: Source[] = [
  usSource,
  nordicSource('HEL'), nordicSource('CPH'), nordicSource('STO'), euronextSource,
  balticSource,
];

interface MarketData {
  items: Listed[];
  failed: string[];
}

// Parsed once a minute per isolate: the quotes endpoint and symbol lookups share it.
// For an hour after, a warm data centre keeps serving the last list if the source has a hiccup.
const loadSource = (source: Source) => memo(`source:${source.id}`, 60, () => source.load(), 3600);

export async function marketData(market: Market): Promise<MarketData> {
  const sources = SOURCES.filter((source) => source.market === market);
  const results = await Promise.allSettled(sources.map(loadSource));
  const seen = new Set<string>();
  const items: Listed[] = [];
  for (const result of results) {
    if (result.status !== 'fulfilled') continue;
    for (const item of result.value) {
      // A share listed twice (two lines, or a clash of tickers) keeps its first entry.
      if (seen.has(item.inst.symbol)) continue;
      seen.add(item.inst.symbol);
      items.push(item);
    }
  }
  // Catalogue stocks stay covered while their source is down.
  for (const instrument of STOCKS) {
    if (MARKET_EXCHANGES[market].includes(instrument.exchange) && !seen.has(instrument.symbol)) items.push({ inst: instrument, quote: null });
  }
  return { items, failed: sources.filter((_, i) => results[i].status === 'rejected').map((source) => source.id) };
}

export async function listChecks(): Promise<{ list: string; ok: boolean; ms: number; error?: string }[]> {
  return Promise.all(SOURCES.map(async (source) => {
    const started = Date.now();
    try {
      await loadSource(source);
      return { list: source.id, ok: true, ms: Date.now() - started };
    } catch (error) {
      return { list: source.id, ok: false, ms: Date.now() - started, error: String((error as Error).message) };
    }
  }));
}

const suffixOf = (symbol: string) => symbol.match(/\.[A-Z]{2}$/)?.[0] ?? '';

// Which shares a source lists changes rarely, so symbol lookups keep the list for an hour per data centre,
// and for a week as a stale copy served while a new one loads, instead of reading the minute-fresh bulk lists.
const instrumentsOf = (source: Source) =>
  shared(`instruments:${source.id}`, 3600, async () => source.instruments?.() ?? (await loadSource(source)).map((item) => item.inst), 7 * 24 * 3600);

export async function resolveSymbol(input: string): Promise<Instrument | undefined> {
  const symbol = input.trim().toUpperCase();
  if (isFundSymbol(symbol)) return (await findFund(symbol))?.inst;
  const known = findInstrument(input);
  if (known) return known;
  if (!isSymbolShaped(symbol)) return undefined;
  for (const source of SOURCES.filter((source) => source.suffixes.includes(suffixOf(symbol)))) {
    const match = (await instrumentsOf(source).catch(() => [])).find((instrument) => instrument.symbol === symbol);
    if (match) return match;
  }
  return undefined;
}
