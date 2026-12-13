import type { Candle, ExchangeId, ExtendedQuote, Instrument, QuarterFigure, Quote, Upcoming } from '../../shared/types';
import { US_PREMARKET_OPEN, zonedParts, zonedTime } from '../../shared/exchanges';
import { cachedJson, daysAgo, fetchText, isoDay, num, shared, UpstreamError } from '../http';
import { NO_UPCOMING, type DetailExtras, type Intraday, type Provider } from './provider';

const API = 'https://api.nasdaq.com/api';
const NEW_YORK = 'America/New_York';

async function fetchNasdaq(path: string, ttl: number): Promise<any> {
  const url = `${API}${path}`;
  const json = ttl > 0 ? await cachedJson(url, ttl) : JSON.parse(await fetchText(url));
  if (!json.data) throw new UpstreamError(`Nasdaq has no data for ${path}`);
  return json.data;
}

// Failing optional calls (fundamentals) must not take the quote down with them.
async function fetchOptionalNasdaq(path: string, ttl: number): Promise<any | null> {
  try {
    return await fetchNasdaq(path, ttl);
  } catch {
    return null;
  }
}

const assetClass = (instrument: Instrument) => (instrument.kind === 'index' ? 'index' : 'stocks');

export function parseNasdaqTime(text: string): string {
  return nasdaqTime(text) ?? new Date().toISOString();
}

function nasdaqTime(text: string): string | null {
  const match = text.match(/([A-Z][a-z]{2}) (\d{1,2}), (\d{4})(?: (\d{1,2}):(\d{2}) (AM|PM))?/);
  if (!match) return null;
  const month = 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(match[1]) / 3 + 1;
  const day = `${match[3]}-${String(month).padStart(2, '0')}-${match[2].padStart(2, '0')}`;
  let hour = match[4] ? Number(match[4]) % 12 : 16;
  if (match[6] === 'PM') hour += 12;
  const hhmm = `${String(hour).padStart(2, '0')}:${match[5] ?? '00'}`;
  return zonedTime(day, hhmm, NEW_YORK).toISOString();
}

interface NasdaqPriceRow {
  date: string;
  close: string;
  open?: string;
  high?: string;
  low?: string;
  volume?: string;
}

export function parseNasdaqRows(rows: NasdaqPriceRow[]): Candle[] {
  const candles: Candle[] = [];
  for (const row of rows) {
    const close = num(row.close);
    if (close === null || close <= 0) continue;
    const [month, day, year] = row.date.split('/').map(Number);
    candles.push({
      t: Date.UTC(year, month - 1, day),
      o: num(row.open) ?? close,
      h: num(row.high) ?? close,
      l: num(row.low) ?? close,
      c: close,
      v: num(row.volume),
    });
  }
  return candles.reverse();
}

interface NasdaqQuarter {
  type: string;
  period: string;
  earnings: number;
  consensus: number | null;
}

function reportedEarnings(data: { earningsPerShare?: NasdaqQuarter[] } | null) {
  return (data?.earningsPerShare ?? []).filter((quarter) => quarter.type === 'PreviousQuarter');
}

function trailingEps(quarters: NasdaqQuarter[]): number | null {
  if (quarters.length < 4) return null;
  return quarters.slice(-4).reduce((sum, quarter) => sum + quarter.earnings, 0);
}

// Before the open and after the close, Nasdaq gives the latest extended-hours trade as primaryData
// and the regular session's close as secondaryData ("Closed at Nov 12, 2026 4:00 PM ET").
export function parseNasdaqInfo(info: any) {
  const closed = String(info.secondaryData?.lastTradeTimestamp ?? '').startsWith('Closed') ? info.secondaryData : null;
  const regular = closed ?? info.primaryData;
  const price = num(regular.lastSalePrice);
  const time = parseNasdaqTime(regular.lastTradeTimestamp ?? '');
  let extended: ExtendedQuote | undefined;
  const lastTrade = closed && num(info.primaryData.lastSalePrice);
  if (price !== null && lastTrade) {
    const tradeTime = parseNasdaqTime(info.primaryData.lastTradeTimestamp ?? '');
    const minutes = zonedParts(new Date(tradeTime), NEW_YORK).minutes;
    const change = lastTrade - price;
    if (tradeTime > time) {
      extended = { session: minutes < 9 * 60 + 30 ? 'pre' : 'post', price: lastTrade, change, changePct: (change / price) * 100, time: tradeTime };
    }
  }
  return {
    price,
    change: num(regular.netChange) ?? 0,
    changePct: num(regular.percentageChange) ?? 0,
    volume: num(regular.volume),
    time,
    // Also when Nasdaq gives the close alone, overnight.
    closed: String(regular.lastTradeTimestamp ?? '').startsWith('Closed'),
    realtime: Boolean(info.primaryData.isRealTime),
    extended,
  };
}

// The daily bar of the session a quote belongs to, once Nasdaq has added it (after the session).
// Nasdaq publishes no opening price otherwise.
export function sessionBar(daily: Candle[], time: string): Candle | null {
  const last = daily[daily.length - 1];
  return last && isoDay(new Date(last.t)) === zonedParts(new Date(time), NEW_YORK).day ? last : null;
}

const usDay = (text: unknown) => {
  const match = String(text ?? '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return match ? `${match[3]}-${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')}` : null;
};

export function parseEarningsDate(data: any, today: string): Upcoming['earnings'] {
  const text = String(data?.reportText ?? '');
  const day = usDay(text.match(/report earnings on\s+([\d/]+)/)?.[1]);
  if (!day || day < today) return null;
  const timing = /before market open/.test(text) ? 'pre' : /after market close/.test(text) ? 'post' : null;
  return { day, estimated: /is estimated/.test(text), timing };
}

export function parseNextDividend(data: any, today: string): Upcoming['dividend'] {
  const row = data?.dividends?.rows?.[0];
  const ahead = (text: unknown) => {
    const day = usDay(text);
    return day && day >= today ? day : null;
  };
  const exDay = ahead(row?.exOrEffDate);
  const payDay = ahead(row?.paymentDate);
  return exDay || payDay ? { exDay, payDay, amount: num(row.amount) } : null;
}

export const nasdaq: Provider = {
  async quote(instrument, daily) {
    const quoteClass = assetClass(instrument);
    const [info, summary, epsData, bars] = await Promise.all([
      fetchNasdaq(`/quote/${instrument.providerId}/info?assetclass=${quoteClass}`, 60),
      instrument.kind === 'stock' ? fetchOptionalNasdaq(`/quote/${instrument.providerId}/summary?assetclass=${quoteClass}`, 300) : null,
      instrument.kind === 'stock' ? fetchOptionalNasdaq(`/quote/${instrument.providerId}/eps`, 6 * 3600) : null,
      daily.catch(() => []),
    ]);
    const { price, change, changePct, volume, time, closed, realtime, extended } = parseNasdaqInfo(info);
    if (price === null) throw new UpstreamError(`Nasdaq returned no price for ${instrument.symbol}`);
    const summaryData = summary?.summaryData ?? {};
    const [high, low] = String(summaryData.TodayHighLow?.value ?? '').split('/').map(num);
    const eps = trailingEps(reportedEarnings(epsData));
    const bar = sessionBar(bars, time);
    const quote: Quote = {
      price,
      change,
      changePct,
      // Outside the session Nasdaq's previous close is the close shown as the price, and its volumes count extended-hours trades.
      prevClose: (closed ? null : num(summaryData.PreviousClose?.value)) ?? price - change,
      open: bar?.o ?? null,
      high: high ?? bar?.h ?? null,
      low: low ?? bar?.l ?? null,
      volume: roundOrNull(closed ? (bar?.v ?? null) : (volume ?? num(summaryData.ShareVolume?.value))),
      time,
      freshness: realtime ? 'realtime' : 'delayed',
      marketCap: num(summaryData.MarketCap?.value),
      pe: eps && eps > 0 ? price / eps : null,
      eps,
      dividend: num(summaryData.AnnualizedDividend?.value),
      dividendYield: num(summaryData.Yield?.value),
      avgVolume: num(summaryData.AverageVolume?.value),
      extended,
    };
    return quote;
  },

  async daily(instrument, years) {
    const from = isoDay(daysAgo(Math.round(years * 365.25)));
    const to = isoDay(new Date());
    const data = await fetchNasdaq(
      `/quote/${instrument.providerId}/historical?assetclass=${assetClass(instrument)}&fromdate=${from}&todate=${to}&limit=2000`,
      0,
    );
    return parseNasdaqRows(data.tradesTable?.rows ?? []);
  },

  async intraday(instrument): Promise<Intraday | null> {
    // Nasdaq answers without data for a few shares (BRK.B): the chart then says there is no intraday series.
    const data = JSON.parse(await fetchText(`${API}/quote/${instrument.providerId}/chart?assetclass=${assetClass(instrument)}`)).data;
    if (!data) return null;
    // The feed stamps points with New York wall-clock time written as if it were UTC.
    // Clocks change at night, so one offset per day holds for the whole session.
    const session: { t: number; price: number }[] = [];
    const premarket: { t: number; price: number }[] = [];
    const offsets = new Map<string, number>();
    for (const point of data.chart ?? []) {
      // A share without trades yet today gets one point of price 0, stamped now.
      if (!(point.y > 0)) continue;
      const wall = new Date(point.x).toISOString();
      const hhmm = wall.slice(11, 16);
      if (hhmm < US_PREMARKET_OPEN || hhmm > '16:00') continue;
      const points = hhmm < '09:30' ? premarket : session;
      const day = wall.slice(0, 10);
      let offset = offsets.get(day);
      if (offset === undefined) {
        offset = zonedTime(day, '12:00', NEW_YORK).getTime() - Date.parse(`${day}T12:00:00Z`);
        offsets.set(day, offset);
      }
      points.push({ t: Math.floor(point.x / 60000) * 60000 + offset, price: point.y });
    }
    return { candles: bucket(session, 1), prevClose: num(data.previousClose), premarket: bucket(premarket, 1) };
  },

  async details(instrument): Promise<DetailExtras> {
    const id = instrument.providerId;
    const [profile, epsData, financials, target] = await Promise.all([
      fetchOptionalNasdaq(`/company/${id}/company-profile`, 24 * 3600),
      fetchOptionalNasdaq(`/quote/${id}/eps`, 6 * 3600),
      fetchOptionalNasdaq(`/company/${id}/financials?frequency=2`, 24 * 3600),
      fetchOptionalNasdaq(`/analyst/${id}/targetprice`, 6 * 3600),
    ]);

    const quarterlyEps = reportedEarnings(epsData).map((quarter) => ({
      period: quarter.period, value: quarter.earnings, estimate: quarter.consensus,
    }));

    const income = financials?.incomeStatementTable;
    const revenueRow = income?.rows?.find((row: any) => row.value1 === 'Total Revenue');
    const quarterlyRevenue: QuarterFigure[] = [];
    if (revenueRow) {
      for (const key of ['value5', 'value4', 'value3', 'value2']) {
        const value = num(revenueRow[key]);
        // Figures are reported in thousands of dollars.
        if (value !== null && income.headers[key]) quarterlyRevenue.push({ period: income.headers[key], value: value * 1000 });
      }
    }

    const consensus = target?.consensusOverview;
    return {
      isin: null,
      industry: profile?.Industry?.value ?? null,
      description: profile?.CompanyDescription?.value ?? null,
      quarterlyEps,
      quarterlyRevenue,
      analysts: consensus
        ? { buy: consensus.buy, hold: consensus.hold, sell: consensus.sell, target: consensus.priceTarget ?? null }
        : null,
    };
  },

  async upcoming(instrument): Promise<Upcoming> {
    if (instrument.kind !== 'stock') return NO_UPCOMING;
    const id = instrument.providerId;
    const [earningsDate, dividends] = await Promise.all([
      fetchOptionalNasdaq(`/analyst/${id}/earnings-date`, 6 * 3600),
      // Nasdaq has dividend history for its own listings only.
      instrument.exchange === 'XNAS' ? fetchOptionalNasdaq(`/quote/${id}/dividends?assetclass=stocks`, 6 * 3600) : null,
    ]);
    const today = zonedParts(new Date(), NEW_YORK).day;
    return { earnings: parseEarningsDate(earningsDate, today), dividend: parseNextDividend(dividends, today) };
  },
};

export interface ScreenerRow {
  ticker: string;
  name: string;
  sector: string;
  industry: string;
  price: number;
  change: number;
  changePct: number;
  volume: number | null;
  marketCap: number | null;
}

// Preferred shares, notes, warrants and units share the screener with ordinary shares.
const NOT_A_SHARE = /\d%|preferred (stock|units)|interest in a share|warrants?\b|equity units?|corporate units/i;
const SHARE_CLASS =
  /\s*(\([^)]*\)\s*)?(Class [A-Z] )?(Common (Stock|Shares|Units)|Ordinary Shares?|Capital Stock|(Exchangeable )?Limited Voting Shares|Subordinate Voting Shares|American Deposit[ao]ry Shares|NY Registry Shares|Spons[a-z]* ADR|ADR|ADS|Limited Partnership Units)\b.*$/i;

export const companyName = (name: string) => name.replace(SHARE_CLASS, '').trim();

// The bulk screener prices are a session behind while the market trades.
export function parseUsScreener(json: any): ScreenerRow[] {
  const rows: ScreenerRow[] = [];
  for (const row of json?.data?.rows ?? []) {
    const price = num(row.lastsale);
    if (price === null || NOT_A_SHARE.test(row.name) || !/^[A-Z][A-Z./]*$/.test(row.symbol)) continue;
    rows.push({
      ticker: row.symbol,
      name: companyName(row.name),
      sector: row.sector,
      industry: row.industry,
      price,
      change: num(row.netchange) ?? 0,
      changePct: num(row.pctchange) ?? 0,
      volume: num(row.volume),
      marketCap: num(row.marketCap) || null,
    });
  }
  return rows;
}

export function usScreener(exchange: ExchangeId): Promise<ScreenerRow[]> {
  return shared(`us:screener:${exchange}`, 60, async () => {
    const market = exchange === 'XNAS' ? 'nasdaq' : 'nyse';
    const url = `${API}/screener/stocks?tableonly=true&download=true&limit=5000&marketcap=mega|large&exchange=${market}`;
    const rows = parseUsScreener(JSON.parse(await fetchText(url, 'application/json', { timeoutMs: 15000 })));
    if (rows.length === 0) throw new UpstreamError(`Nasdaq screener returned no ${market} shares`);
    return rows;
    // If Nasdaq stops answering, the last list stands in for six hours; the largest shares still get live quotes.
  }, 6 * 3600);
}

export interface WatchlistRow {
  ticker: string;
  price: number;
  change: number;
  changePct: number;
  volume: number | null;
  time: string;
}

// After the close Nasdaq gives the session's date alone, without a time or offset ("Nov 13, 2026"),
// the same for every row: each date is converted once.
const closes = new Map<string, number>();
function closeTime(text: string): number {
  if (!closes.has(text)) {
    if (closes.size > 20) closes.clear();
    closes.set(text, Date.parse(nasdaqTime(text) ?? ''));
  }
  return closes.get(text)!;
}

// Live last-sale quotes of up to 20 shares per call.
export function parseWatchlist(json: any): WatchlistRow[] {
  const rows: WatchlistRow[] = [];
  for (const row of json?.data ?? []) {
    const price = num(row.lastSalePrice);
    const stamp = String(row.lastTradeTimestampDateTime ?? '');
    const time = /[zZ]|[+-]\d\d:\d\d$/.test(stamp) ? Date.parse(stamp) : closeTime(String(row.lastTradeTimestamp ?? ''));
    if (price === null || Number.isNaN(time)) continue;
    rows.push({
      ticker: row.symbol,
      price,
      change: num(row.netChange) ?? 0,
      changePct: num(row.percentageChange) ?? 0,
      volume: num(row.volume),
      time: new Date(time).toISOString(),
    });
  }
  return rows;
}

const WATCHLIST_SIZE = 20;

export async function usWatchlist(tickers: string[]): Promise<WatchlistRow[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < tickers.length; i += WATCHLIST_SIZE) chunks.push(tickers.slice(i, i + WATCHLIST_SIZE));
  const parts = await Promise.all(
    chunks.map(async (chunk) => {
      const query = chunk.map((t) => `symbol=${encodeURIComponent(`${t.toLowerCase()}|stocks`)}`).join('&');
      return parseWatchlist(JSON.parse(await fetchText(`${API}/quote/watchlist?${query}`)));
    }),
  );
  return parts.flat();
}

const roundOrNull = (value: number | null) => (value === null ? null : Math.round(value));

export function bucket(points: { t: number; price: number; volume?: number }[], minutes: number): Candle[] {
  const size = minutes * 60000;
  const bars = new Map<number, Candle>();
  for (const point of points) {
    const t = Math.floor(point.t / size) * size;
    const bar = bars.get(t);
    if (!bar) {
      bars.set(t, { t, o: point.price, h: point.price, l: point.price, c: point.price, v: point.volume ?? null });
    } else {
      bar.h = Math.max(bar.h, point.price);
      bar.l = Math.min(bar.l, point.price);
      bar.c = point.price;
      if (point.volume != null) bar.v = (bar.v ?? 0) + point.volume;
    }
  }
  return [...bars.values()].sort((a, b) => a.t - b.t);
}
