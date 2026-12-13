import type { History, StockSummary } from '../shared/types';

export function stock(overrides: Partial<StockSummary>): StockSummary {
  return {
    symbol: 'X', name: 'X', kind: 'stock', exchange: 'XNAS', currency: 'USD', region: 'US', sector: 'T',
    provider: 'nasdaq', price: 100, change: 0, changePct: 0, prevClose: 100, open: null, high: null,
    low: null, volume: null, time: '2026-11-10T15:00:00Z', freshness: 'realtime', marketCap: null, pe: null, eps: null,
    dividend: null, dividendYield: null, avgVolume: null, high52: null, low52: null, return1Y: null, spark: [],
    ...overrides,
  };
}

export function history(points: [number, number][], warmup = 0): History {
  return {
    symbol: 'AAPL', range: '1Y', interval: 'day', warmup, prevClose: null,
    candles: points.map(([t, c]) => ({ t, o: c, h: c, l: c, c, v: null })),
  };
}
