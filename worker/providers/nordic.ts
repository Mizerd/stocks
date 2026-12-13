import type { Candle, Instrument, Quote } from '../../shared/types';
import { EXCHANGES, zonedTime } from '../../shared/exchanges';
import { cachedJson, daysAgo, fetchText, isoDay, LIVE_GRACE, num, shared, UpstreamError } from '../http';
import { bucket } from './nasdaq';
import { NO_EXTRAS, type DetailExtras, type Intraday, type Provider } from './provider';

const API = 'https://api.nasdaq.com/api/nordic';

async function fetchNordic(instrument: Instrument, path: string, ttl: number): Promise<any> {
  const separator = path.includes('?') ? '&' : '?';
  const url = `${API}/instruments/${instrument.providerId}/${path}${separator}assetClass=SHARES&lang=en`;
  const json = ttl > 0 ? await cachedJson(url, ttl) : JSON.parse(await fetchText(url));
  if (!json.data) throw new UpstreamError(`Nasdaq Nordic has no data for ${instrument.symbol}`);
  return json.data;
}

function parseTime(text: string, timezone: string): string {
  const match = text.match(/(\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))?/);
  if (!match) return new Date().toISOString();
  return zonedTime(match[1], match[2] ?? '17:00', timezone).toISOString();
}

interface NordicChartPoint {
  x: number;
  y: number;
  z: Record<string, unknown>;
}

export function parseNordicChart(points: NordicChartPoint[]): Candle[] {
  return points
    .map((point) => {
      const close = num(point.z.close) ?? point.y;
      return {
        t: point.x * 1000,
        o: num(point.z.open) ?? close,
        h: num(point.z.high) ?? close,
        l: num(point.z.low) ?? close,
        c: close,
        v: num(point.z.volume),
      };
    })
    .filter((candle) => candle.c > 0);
}

export const nordic: Provider = {
  async quote(instrument) {
    const [info, summary] = await Promise.all([fetchNordic(instrument, 'info', 60), fetchNordic(instrument, 'summary', 300)]);
    const header = info.qdHeader;
    const primary = header.primaryData;
    const price = num(primary.lastSalePrice);
    if (price === null) throw new UpstreamError(`Nasdaq Nordic returned no price for ${instrument.symbol}`);
    const change = num(primary.netChange) ?? 0;
    const summaryData = summary.summaryData ?? {};
    const [low, high] = String(summaryData.todayHighLow?.value ?? '').split('/').map(num);
    const quote: Quote = {
      price,
      change,
      changePct: num(primary.percentageChange) ?? 0,
      prevClose: price - change,
      open: num(summaryData.openingPrice?.value),
      high: high ?? null,
      low: low ?? null,
      volume: num(summaryData.volume?.value),
      time: parseTime(primary.lastTradeTimestamp ?? '', EXCHANGES[instrument.exchange].timezone),
      freshness: 'delayed',
      marketCap: num(summaryData.marketCap?.value),
      pe: null,
      eps: null,
      dividend: null,
      dividendYield: null,
      avgVolume: null,
    };
    return quote;
  },

  async daily(instrument, years) {
    const from = isoDay(daysAgo(Math.round(years * 365.25)));
    const data = await fetchNordic(instrument, `chart?fromDate=${from}&toDate=${isoDay(new Date())}`, 0);
    return parseNordicChart(data.CP ?? []);
  },

  async intraday(instrument): Promise<Intraday> {
    const data = await fetchNordic(instrument, 'chart', 0);
    const points = (data.CP ?? []).map((point: Pick<NordicChartPoint, 'x' | 'y'>) => ({ t: point.x * 1000, price: point.y }));
    return { candles: bucket(points, 1), prevClose: num(data.chartData?.previousClose) };
  },

  async details(instrument): Promise<DetailExtras> {
    const summary = await fetchNordic(instrument, 'summary', 300);
    return { ...NO_EXTRAS, isin: summary.summaryData?.isin?.value ?? null };
  },
};

export type NordicMarket = 'HEL' | 'CPH' | 'STO';

export interface NordicRow {
  orderbookId: string;
  ticker: string;
  name: string;
  isin: string;
  currency: string;
  sector: string;
  price: number | null;
  change: number | null;
  changePct: number | null;
  volume: number | null;
}

export function parseNordicScreener(json: any): NordicRow[] {
  return (json?.data?.instrumentListing?.rows ?? []).map((row: any) => ({
    orderbookId: row.orderbookId,
    ticker: row.symbol,
    name: row.fullName,
    isin: row.isin,
    currency: row.currency,
    sector: row.sector,
    price: num(row.lastSalePrice),
    change: num(row.netChange),
    changePct: num(row.percentageChange),
    volume: num(row.volume),
  }));
}

// The rows carry no time, so the list keeps when it was fetched.
export function nordicScreener(market: NordicMarket): Promise<{ fetched: string; rows: NordicRow[] }> {
  return shared(`nordic:screener:${market}`, 60, async () => {
    const url = `${API}/screener/shares?category=MAIN_MARKET&tableonly=true&market=${market}`;
    const rows = parseNordicScreener(JSON.parse(await fetchText(url)));
    if (rows.length === 0) throw new UpstreamError(`Nasdaq Nordic screener returned no ${market} shares`);
    return { fetched: new Date().toISOString(), rows };
  }, LIVE_GRACE);
}

export function parseNordicSummaryMeta(json: any): { shares: number | null; icb: string | null; segment: string | null } {
  const summaryData = json?.data?.summaryData ?? {};
  const icb = String(summaryData.icbCode?.value ?? '').trim();
  return { shares: num(summaryData.shares?.value) || null, icb: /^\d{4}$/.test(icb) ? icb : null, segment: summaryData.insSegment?.value || null };
}
