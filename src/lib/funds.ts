import { useEffect, useState } from 'react';
import type { FundRow, StockSummary } from '../../shared/types';
import { fetchJson } from './api';

let funds: Promise<FundRow[]> | undefined;
let loaded: FundRow[] = [];
let failed: string[] = [];

export function loadFunds(): Promise<FundRow[]> {
  funds ??= fetchJson<{ items: FundRow[]; failed: string[] }>('/api/funds').then((response) => {
    failed = response.failed;
    loaded = response.items;
    return loaded;
  });
  funds.catch(() => (funds = undefined));
  return funds;
}

export const loadedFunds = () => loaded;

interface FundsState {
  funds: FundRow[] | null;
  failed: string[];
  error: boolean;
}

export function useFunds(): FundsState {
  const [state, setState] = useState<FundsState>({ funds: loaded.length ? loaded : null, failed, error: false });
  useEffect(() => {
    let alive = true;
    loadFunds().then(
      (items) => alive && setState({ funds: items, failed, error: false }),
      () => alive && setState({ funds: [], failed: [], error: true }),
    );
    return () => {
      alive = false;
    };
  }, []);
  return state;
}

export function fundSummary(row: FundRow): StockSummary {
  const { isin: _isin, navDate: _navDate, ongoingCharge: _fee, risk: _risk, history: _history, change, changePct, ...listing } = row;
  return {
    ...listing,
    change: change ?? 0,
    changePct: changePct ?? 0,
    prevClose: row.price - (change ?? 0),
    open: null, high: null, low: null, volume: null, freshness: 'eod',
    marketCap: null, pe: null, eps: null, dividend: null, dividendYield: null, avgVolume: null,
    high52: null, low52: null, spark: [],
  };
}

export function fundCompanies(rows: FundRow[]): string[] {
  return [...new Set(rows.map((response) => response.company ?? ''))].filter(Boolean).sort((a, b) => a.localeCompare(b));
}

export function withoutCompany(name: string, company: string | undefined): string {
  return company && name.startsWith(`${company} `) ? name.slice(company.length + 1) : name;
}
