import type { Candle, FundFacts, Instrument, Quote } from '../../shared/types';
import { UpstreamError } from '../http';
import { emptyFundamentals, NO_EXTRAS, type DetailExtras, type Provider } from './provider';

export interface FundEntry {
  inst: Instrument;
  facts: FundFacts;
  price: number;
  prevClose: number | null;
  time: string;
}

export function fundProvider(list: () => Promise<FundEntry[]>, navs: (instrument: Instrument, years: number) => Promise<Candle[]>): Provider {
  const entry = async (instrument: Instrument) => {
    const found = (await list()).find((item) => item.inst.symbol === instrument.symbol);
    if (!found) throw new UpstreamError(`No NAV for ${instrument.symbol}`);
    return found;
  };
  return {
    async quote(instrument): Promise<Quote> {
      const { price, prevClose, time } = await entry(instrument);
      const change = prevClose === null ? 0 : price - prevClose;
      return {
        price, change, changePct: prevClose ? (change / prevClose) * 100 : 0, prevClose: prevClose ?? price,
        open: null, high: null, low: null, volume: null, time, freshness: 'eod', ...emptyFundamentals(),
      };
    },
    daily: navs,
    intraday: async () => null,
    // Where the source publishes a history, market.ts replaces the returns with ones measured on it.
    async details(instrument): Promise<DetailExtras> {
      const { facts } = await entry(instrument);
      return { ...NO_EXTRAS, isin: facts.isin, fund: facts };
    },
  };
}

// Funds load their whole five-year history at once; every chart range and return reads the same series.
export const FUND_YEARS = 5.2;
