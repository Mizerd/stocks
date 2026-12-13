import { toListing } from '../shared/catalog';
import { EXCHANGES, latestSession, zonedParts, zonedTime, type Exchange } from '../shared/exchanges';
import type { Candle, History, Instrument, IntradaySession, ProviderId, Range, StockDetail, StockSummary, Upcoming } from '../shared/types';
import { edgeKeep, edgeRead, memo, shared } from './http';
import { fundReturns } from '../shared/funds';
import { baltic } from './providers/baltic';
import { euronext } from './providers/euronext';
import { FUND_YEARS } from './providers/funds';
import { nasdaq } from './providers/nasdaq';
import { nordic } from './providers/nordic';
import { pensionikeskus } from './providers/pensionikeskus';
import { NO_EXTRAS, NO_UPCOMING, type Intraday, type Provider } from './providers/provider';
import { robur } from './providers/robur';

export const PROVIDERS: Record<ProviderId, Provider> = { nasdaq, nordic, euronext, baltic, robur, pensionikeskus };

const DAY = 24 * 3600 * 1000;
const WARMUP_BARS = 50;
// A little over a year, so the 1Y window still has warm-up bars in front of it.
const SUMMARY_YEARS = 1.35;

const RANGE_DAYS: Record<Exclude<Range, '1D' | 'YTD'>, number> = {
  '5D': 7, '1W': 7, '1M': 31, '3M': 92, '6M': 183, '1Y': 366, '5Y': 5 * 366,
};

function daily(instrument: Instrument, years: number, edge = true): Promise<Candle[]> {
  if (instrument.kind === 'fund') {
    return shared(`navs:${instrument.symbol}`, 3 * 3600, () => PROVIDERS[instrument.provider].daily(instrument, FUND_YEARS), 24 * 3600);
  }
  const keep = edge && years === SUMMARY_YEARS ? shared : memo;
  return keep(`daily:${instrument.symbol}:${years}`, 900, () => PROVIDERS[instrument.provider].daily(instrument, years));
}

export function summary(instrument: Instrument, edge = true): Promise<StockSummary> {
  return memo(`summary:${instrument.symbol}`, 60, async () => {
    const bars = daily(instrument, SUMMARY_YEARS, edge);
    const [candles, quote] = await Promise.all([bars, PROVIDERS[instrument.provider].quote(instrument, bars)]);
    return { ...toListing(instrument), ...quote, avgVolume: quote.avgVolume ?? averageVolume(candles), ...yearStats(candles, quote.price) };
  });
}

export function averageVolume(daily: Candle[]): number | null {
  const volumes = daily.slice(-63).flatMap((candle) => (candle.v ? [candle.v] : []));
  return volumes.length >= 20 ? Math.round(volumes.reduce((sum, volume) => sum + volume, 0) / volumes.length) : null;
}

export function yearStats(daily: Candle[], price: number) {
  const yearAgo = Date.now() - 365 * DAY;
  const year = daily.filter((candle) => candle.t >= yearAgo);
  // The close on, or just before, the day one year ago.
  const base = daily.filter((candle) => candle.t < yearAgo).pop();
  return {
    high52: year.length ? Math.max(price, ...year.map((candle) => candle.h)) : null,
    low52: year.length ? Math.min(price, ...year.map((candle) => candle.l)) : null,
    return1Y: base ? (price / base.c - 1) * 100 : null,
    spark: daily.slice(-28).map((candle) => candle.c),
  };
}

export async function history(instrument: Instrument, range: Range): Promise<History | null> {
  // Funds have one NAV a day: no intraday chart.
  if (instrument.kind === 'fund' && (range === '1D' || range === '5D')) return null;
  if (range === '1D') {
    const day = await memo(`intraday:${instrument.symbol}`, 60, () => loadIntradaySession(instrument, new Date()));
    return day && { symbol: instrument.symbol, range, interval: 'intraday', warmup: 0, ...day };
  }

  const weekly = range === '5Y';
  const candles = await daily(instrument, weekly ? 6.1 : SUMMARY_YEARS);
  const from = range === 'YTD' ? Date.UTC(new Date().getUTCFullYear(), 0, 1) : Date.now() - RANGE_DAYS[range] * DAY;
  const bars = weekly ? toWeekly(candles) : candles;
  const firstVisible = bars.findIndex((candle) => candle.t >= from);
  if (firstVisible < 0) return null;
  const start = Math.max(0, firstVisible - WARMUP_BARS);
  return {
    symbol: instrument.symbol,
    range,
    interval: weekly ? 'week' : 'day',
    warmup: firstVisible - start,
    candles: bars.slice(start),
    prevClose: firstVisible > 0 ? bars[firstVisible - 1].c : null,
  };
}

export interface SessionBars {
  candles: Candle[];
  prevClose: number | null;
  session: IntradaySession;
}

// Long enough to carry Friday's session over a weekend.
const KEEP_SESSION_SECONDS = 4 * 24 * 3600;

async function loadIntradaySession(instrument: Instrument, now: Date): Promise<SessionBars | null> {
  const provider = PROVIDERS[instrument.provider];
  const exchange = EXCHANGES[instrument.exchange];
  const fresh = await provider.intraday(instrument);
  if (!fresh) return null;
  const current = currentSession(fresh, exchange, now);
  // Sources that serve today only: keep today's bars for the morning after, in this data centre.
  const key = `session:${instrument.symbol}`;
  if (current?.session.kind === 'today' && !provider.pastIntraday) edgeKeep(key, current, KEEP_SESSION_SECONDS);
  if (current) return current;
  const earlier = provider.pastIntraday
    ? await provider.pastIntraday(instrument, previousTradingDay(exchange, now))
    : await edgeRead<SessionBars>(key);
  return previousSession(earlier, exchange, now);
}

const dayOf = (bars: Candle[], exchange: Exchange) => zonedParts(new Date(bars[0].t), exchange.timezone).day;

export function previousTradingDay(exchange: Exchange, now: Date): string {
  const midnight = zonedTime(zonedParts(now, exchange.timezone).day, '00:00', exchange.timezone);
  return zonedParts(latestSession(exchange, new Date(midnight.getTime() - 1)).opens, exchange.timezone).day;
}

export function currentSession(fresh: Intraday, exchange: Exchange, now: Date): SessionBars | null {
  const { candles, prevClose, premarket = [] } = fresh;
  const today = zonedParts(now, exchange.timezone).day;
  if (candles.length > 0) {
    const day = dayOf(candles, exchange);
    if (day === today) return { candles, prevClose, session: { kind: 'today', day } };
    return previousSession(fresh, exchange, now);
  }
  if (premarket.length > 0 && dayOf(premarket, exchange) === today) {
    return { candles: premarket, prevClose, session: { kind: 'premarket', day: today } };
  }
  return null;
}

export function previousSession(earlier: Intraday | null, exchange: Exchange, now: Date): SessionBars | null {
  if (!earlier || earlier.candles.length === 0) return null;
  const day = dayOf(earlier.candles, exchange);
  if (day !== previousTradingDay(exchange, now)) return null;
  return { candles: earlier.candles, prevClose: earlier.prevClose, session: { kind: 'previous', day } };
}

// Weeks start on Monday; 1970-01-05 was one.
export function toWeekly(daily: Candle[]): Candle[] {
  const weeks: Candle[] = [];
  for (const candle of daily) {
    const monday = Math.floor((candle.t - 4 * DAY) / (7 * DAY)) * 7 * DAY + 4 * DAY;
    const week = weeks[weeks.length - 1];
    if (week && week.t === monday) {
      week.h = Math.max(week.h, candle.h);
      week.l = Math.min(week.l, candle.l);
      week.c = candle.c;
      if (candle.v != null) week.v = (week.v ?? 0) + candle.v;
    } else {
      weeks.push({ ...candle, t: monday });
    }
  }
  return weeks;
}

export async function upcoming(instrument: Instrument): Promise<Upcoming> {
  const provider = PROVIDERS[instrument.provider];
  return provider.upcoming ? provider.upcoming(instrument).catch(() => NO_UPCOMING) : NO_UPCOMING;
}

export async function detail(instrument: Instrument): Promise<StockDetail> {
  const provider = PROVIDERS[instrument.provider];
  const [stockSummary, extras] = await Promise.all([
    summary(instrument),
    provider.details ? provider.details(instrument).catch(() => NO_EXTRAS) : NO_EXTRAS,
  ]);
  if (extras.fund?.history) {
    const navs = await daily(instrument, FUND_YEARS).catch(() => []);
    if (navs.length > 0) return { summary: stockSummary, ...extras, fund: { ...extras.fund, returns: fundReturns(navs) } };
  }
  return { summary: stockSummary, ...extras };
}
