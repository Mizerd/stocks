import type { Candle, Instrument, Quote } from '../../shared/types';
import { EXCHANGES, zonedParts, zonedTime, type Exchange, lastSessionTime, latestSession } from '../../shared/exchanges';
import { fetchBytes, fetchText, daysAgo, isoDay, LIVE_GRACE, num, shared, UpstreamError } from '../http';
import { unzipFile } from '../unzip';
import { bucket } from './nasdaq';
import { emptyFundamentals, NO_EXTRAS, type DetailExtras, type Intraday, type Provider } from './provider';

const BASE = 'https://nasdaqbaltic.com/statistics/en';

export interface BalticRow {
  isin: string;
  ticker: string;
  name: string;
  industry: string;
  supersector: string;
  // VLN, RIG or TLN.
  home: string;
  last: number | null;
  change: number | null;
  changePct: number | null;
  volume: number | null;
  prevClose: number | null;
}

const decode = (text: string) =>
  text.replaceAll('&quot;', '"').replaceAll('&#039;', "'").replaceAll('&amp;', '&').trim();
const cellText = (html: string) => decode(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));

export function parseBalticShareList(html: string): { asOf: string | null; rows: Record<string, BalticRow> } {
  const rows: Record<string, BalticRow> = {};
  for (const tableRow of html.match(/<tr>[\s\S]*?<\/tr>/g) ?? []) {
    const isin = tableRow.match(/instrument\/([A-Z]{2}[A-Z0-9]{10})\/trading/)?.[1];
    if (!isin) continue;
    const cells = tableRow.match(/<td[^>]*>[\s\S]*?<\/td>/g) ?? [];
    const text = (i: number) => cells[i] && cellText(cells[i]);
    // Company, Ticker, Last, +/-, %, Bid, Ask, Trades, Volume, Turnover, Previous close, Industry, Supersector, Home, ...
    rows[isin] = {
      isin,
      ticker: text(1),
      name: decode(tableRow.match(/data-sort-by="([^"]*)"/)?.[1] ?? text(0)),
      industry: decode(cells[11]?.match(/title="([^"]*)"/)?.[1] ?? ''),
      supersector: decode(cells[12]?.match(/title="([^"]*)"/)?.[1] ?? ''),
      home: text(13),
      last: num(text(2)),
      change: num(text(3)),
      changePct: num(text(4)),
      volume: num(text(8)),
      prevClose: num(text(10)),
    };
  }
  const asOf = html.match(/Last update:\s*(\d{2}\.\d{2}\.\d{4} \d{2}:\d{2})/)?.[1] ?? null;
  return { asOf, rows };
}

// Cells: "Company TICKER", home market, value at the start, value at the end, change %.
export function parseBalticCapitalization(html: string): Record<string, number> {
  const caps: Record<string, number> = {};
  for (const tableRow of html.match(/<tr>[\s\S]*?<\/tr>/g) ?? []) {
    const isin = tableRow.match(/instrument\/([A-Z]{2}[A-Z0-9]{10})\/trading/)?.[1];
    const cells = tableRow.match(/<td[^>]*>[\s\S]*?<\/td>/g) ?? [];
    const marketCap = cells[3] ? num(cellText(cells[3])) : null;
    if (isin && marketCap) caps[isin] = marketCap;
  }
  return caps;
}

function parseAsOf(text: string | null): string | null {
  const match = text?.match(/(\d{2})\.(\d{2})\.(\d{4}) (\d{2}:\d{2})/);
  if (!match) return null;
  return zonedTime(`${match[3]}-${match[2]}-${match[1]}`, match[4], 'Europe/Vilnius').toISOString();
}

// The list page keeps refreshing its "last update" stamp after the close, so cap it at the bell.
export function quoteTime(asOf: string | null, exchange: Exchange): string {
  return lastSessionTime(exchange, new Date(parseAsOf(asOf) ?? Date.now())).toISOString();
}

// The exchange's price-history export is an .xlsx file; this reads its only sheet. Columns:
// Date, Average, Open, High, Low, Close, Last (the reported price), Adj. factor, Last adjusted, Change %, Bid, Ask, Trades, Volume, ...
export function parseBalticSheet(xml: string): Candle[] {
  const rows: Record<string, number>[] = [];
  let rowNumber = '';
  for (const match of xml.matchAll(/<c r="([ACDEFGN])(\d+)"(?: s="\d+")?><v>([^<]*)<\/v>/g)) {
    if (match[2] !== rowNumber) {
      rowNumber = match[2];
      rows.push({});
    }
    rows[rows.length - 1][match[1]] = Number(match[3]);
  }
  const candles: Candle[] = [];
  for (const { A: serial, C: open, D: high, E: low, F: closePrice, G: lastPrice, N: volume } of rows) {
    const close = lastPrice || closePrice;
    if (!serial || !close) continue;
    candles.push({
      t: Math.round((serial - 25569) * 86400000),
      o: open || close,
      h: high || close,
      l: low || close,
      c: close,
      v: volume ?? null,
    });
  }
  return candles.sort((a, b) => a.t - b.t);
}

// Before the open and on days without trading the plain page shows a new, empty day,
// so the latest session's list is asked for by date until today's session has started.
export function balticListUrl(now: Date): string {
  const session = latestSession(EXCHANGES.XLIT, now);
  const day = zonedParts(session.opens, 'Europe/Vilnius').day;
  return day === zonedParts(now, 'Europe/Vilnius').day ? `${BASE}/shares` : `${BASE}/shares?date=${day}`;
}

export function balticShareList() {
  return shared('baltic:shares', 60, async () => {
    const list = parseBalticShareList(await fetchText(balticListUrl(new Date()), 'text/html'));
    if (Object.keys(list.rows).length === 0) throw new UpstreamError('Nasdaq Baltic share list is unavailable');
    return list;
  }, LIVE_GRACE);
}

async function indexSeries(instrument: Instrument, years: number): Promise<Candle[]> {
  const from = isoDay(daysAgo(Math.round(years * 365.25)));
  const url = `${BASE}/charts/charts_data_json?filter=1&indexes%5B%5D=${instrument.providerId}&start=${from}&end=${isoDay(new Date())}`;
  const json = JSON.parse(await fetchText(url));
  const chart = json.data?.charts?.find((series: { id: string }) => series.id === instrument.providerId);
  if (!chart) throw new UpstreamError(`Nasdaq Baltic has no data for ${instrument.symbol}`);
  return chart.data.map(([t, value]: [number, number]) => ({ t: dayStart(t), o: value, h: value, l: value, c: value, v: null }));
}

async function dayChart(instrument: Instrument, day: string): Promise<Intraday | null> {
  const url = `${BASE}/instrument/${instrument.providerId}/trading/chart_price_json?start=${day}&end=${day}`;
  const data = JSON.parse(await fetchText(url)).data;
  if (data?.chart_type !== 'intraday') return null;
  const points = (data.data ?? []).map(([t, price, volume]: number[]) => ({ t, price, volume }));
  return { candles: bucket(points, 1), prevClose: data.prev_last_price ?? null };
}

const dayStart = (t: number) => Math.floor(t / 86400000) * 86400000;

export const baltic: Provider = {
  async quote(instrument, dailyBars) {
    const exchange = EXCHANGES[instrument.exchange];
    const [daily, list] = await Promise.all([dailyBars, instrument.kind === 'index' ? null : balticShareList().catch(() => null)]);
    if (instrument.kind === 'index') {
      // Index values come from the daily series: today's value updates during the session.
      const last = daily[daily.length - 1];
      const prev = daily[daily.length - 2];
      if (!last || !prev) throw new UpstreamError(`Nasdaq Baltic returned no values for ${instrument.symbol}`);
      const day = isoDay(new Date(last.t));
      const isToday = day === zonedParts(new Date(), exchange.timezone).day;
      return {
        price: last.c, change: last.c - prev.c, changePct: ((last.c - prev.c) / prev.c) * 100, prevClose: prev.c,
        open: null, high: null, low: null, volume: null,
        time: isToday ? new Date().toISOString() : zonedTime(day, exchange.close, exchange.timezone).toISOString(),
        freshness: 'delayed',
        ...emptyFundamentals(),
      };
    }

    const row = list?.rows[instrument.providerId];
    const lastBar = daily[daily.length - 1];
    const prevBar = daily[daily.length - 2];

    // Without the live list (it is sometimes refused), fall back to the last daily close.
    if (!list || row?.last == null) {
      if (!lastBar || !prevBar) throw new UpstreamError(`Nasdaq Baltic returned no price for ${instrument.symbol}`);
      return {
        price: lastBar.c, change: lastBar.c - prevBar.c, changePct: (lastBar.c / prevBar.c - 1) * 100, prevClose: prevBar.c,
        open: lastBar.o, high: lastBar.h, low: lastBar.l, volume: lastBar.v,
        time: zonedTime(isoDay(new Date(lastBar.t)), exchange.close, exchange.timezone).toISOString(),
        freshness: 'eod',
        ...emptyFundamentals(),
      };
    }

    const price = row.last;
    const prevClose = row.prevClose ?? price - (row.change ?? 0);
    const quote: Quote = {
      price,
      change: row.change ?? price - prevClose,
      changePct: row.changePct ?? (price / prevClose - 1) * 100,
      prevClose,
      open: lastBar?.o ?? null,
      high: lastBar?.h ?? null,
      low: lastBar?.l ?? null,
      volume: row.volume,
      time: quoteTime(list.asOf, exchange),
      freshness: 'delayed',
      ...emptyFundamentals(),
    };
    return quote;
  },

  async daily(instrument, years) {
    if (instrument.kind === 'index') return indexSeries(instrument, years);
    const from = isoDay(daysAgo(Math.round(years * 365.25)));
    const url = `${BASE}/instrument/${instrument.providerId}/trading/chart_price_download?start=${from}&end=${isoDay(new Date())}`;
    const sheet = await unzipFile(await fetchBytes(url), 'xl/worksheets/sheet1.xml');
    if (sheet === null) throw new UpstreamError('Unexpected Nasdaq Baltic export format');
    return parseBalticSheet(sheet);
  },

  async intraday(instrument) {
    return instrument.kind === 'index' ? null : dayChart(instrument, zonedParts(new Date(), 'Europe/Vilnius').day);
  },

  async pastIntraday(instrument, day) {
    return instrument.kind === 'index' ? null : dayChart(instrument, day);
  },

  async details(instrument): Promise<DetailExtras> {
    return { ...NO_EXTRAS, isin: instrument.kind === 'stock' ? instrument.providerId : null };
  },
};
