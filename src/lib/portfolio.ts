import type { FxRates, Sector, StockSummary } from '../../shared/types';
import { toEur } from './api';
import type { ListEntry, SortKey } from './myList';
import { returnsPct } from './indicators';
import { rangePosition } from './returns';

export type Holding = ListEntry & { quantity: number; buyPrice: number };

export const hasPosition = (entry: ListEntry): entry is Holding => entry.quantity != null && entry.buyPrice != null;

export interface Position {
  holding: Holding;
  stock: StockSummary;
  valueEur: number;
  costEur: number;
  gainEur: number;
  gainPct: number;
  dayEur: number;
  dividendEur: number | null;
  // Share of the whole portfolio, cash included.
  weight: number;
}

export interface Valuation {
  positions: Position[];
  holdingsEur: number;
  totalEur: number;
  costEur: number;
  gainEur: number;
  gainPct: number;
  dayEur: number;
  dayPct: number;
}

export function valuePortfolio(entries: ListEntry[], stocks: StockSummary[], fx: FxRates, cashEur = 0): Valuation {
  const positions: Position[] = [];
  for (const holding of entries.filter(hasPosition)) {
    const stock = stocks.find((candidate) => candidate.symbol === holding.symbol);
    const valueEur = stock && toEur(holding.quantity * stock.price, stock.currency, fx);
    const costEur = stock && toEur(holding.quantity * holding.buyPrice, stock.currency, fx);
    if (!stock || valueEur == null || costEur == null) continue;
    positions.push({
      holding,
      stock,
      valueEur,
      costEur,
      gainEur: valueEur - costEur,
      gainPct: costEur ? (valueEur / costEur - 1) * 100 : 0,
      dayEur: valueEur - valueEur / (1 + stock.changePct / 100),
      dividendEur: stock.dividend == null ? null : toEur(holding.quantity * stock.dividend, stock.currency, fx),
      weight: 0,
    });
  }
  const sum = (getAmount: (position: Position) => number) => positions.reduce((total, position) => total + getAmount(position), 0);
  const holdingsEur = sum((position) => position.valueEur);
  const totalEur = holdingsEur + cashEur;
  const costEur = sum((position) => position.costEur);
  const dayEur = sum((position) => position.dayEur);
  for (const position of positions) position.weight = totalEur ? position.valueEur / totalEur : 0;
  return {
    positions: positions.sort((left, right) => right.valueEur - left.valueEur),
    holdingsEur,
    totalEur,
    costEur,
    gainEur: holdingsEur - costEur,
    gainPct: costEur ? (holdingsEur / costEur - 1) * 100 : 0,
    dayEur,
    dayPct: holdingsEur - dayEur ? (dayEur / (holdingsEur - dayEur)) * 100 : 0,
  };
}

export interface Slice {
  // X is cash, O a stock whose source gives no sector, N funds.
  sector: Sector | 'X' | 'O' | 'N';
  valueEur: number;
  share: number;
}

export function allocation(valuation: Valuation, cashEur: number): Slice[] {
  const bySector = new Map<Sector | 'O' | 'N', number>();
  for (const position of valuation.positions) {
    const sector = position.stock.kind === 'fund' ? 'N' : (position.stock.sector ?? 'O');
    bySector.set(sector, (bySector.get(sector) ?? 0) + position.valueEur);
  }
  const slices: Slice[] = [...bySector.entries()]
    .map(([sector, valueEur]) => ({ sector, valueEur, share: valueEur / valuation.totalEur }))
    .sort((left, right) => right.valueEur - left.valueEur);
  if (cashEur > 0) slices.push({ sector: 'X', valueEur: cashEur, share: cashEur / valuation.totalEur });
  return slices;
}

// Percentage return of today's holdings over a set of aligned closes, at today's exchange rates.
export function portfolioReturns(positions: Position[], closes: number[][], fx: FxRates): number[] {
  const dayCount = Math.max(0, ...closes.map((prices) => prices.length));
  const values: number[] = [];
  for (let day = 0; day < dayCount; day++) {
    let total = 0;
    for (const [index, position] of positions.entries()) {
      if (!closes[index].length) continue;
      const value = position.holding.quantity * closes[index][day];
      total += toEur(value, position.stock.currency, fx) ?? 0;
    }
    values.push(total);
  }
  return returnsPct(values);
}

export interface Row {
  entry: ListEntry;
  stock?: StockSummary;
  position?: Position;
}

export function yearRange(stock: StockSummary | undefined): { low: number; high: number; position: number } | null {
  if (!stock || stock.low52 === null || stock.high52 === null) return null;
  const position = rangePosition(stock.low52, stock.high52, stock.price);
  return position === null ? null : { low: stock.low52, high: stock.high52, position };
}

export function listRows(entries: ListEntry[], stocks: StockSummary[], valuation: Valuation): Row[] {
  return entries.map((entry) => ({
    entry,
    stock: stocks.find((stock) => stock.symbol === entry.symbol),
    position: valuation.positions.find((position) => position.holding === entry),
  }));
}

const SORT_VALUE: Record<Exclude<SortKey, 'symbol'>, (row: Row) => number | undefined> = {
  value: (row) => row.position?.valueEur,
  gain: (row) => row.position?.gainEur,
  gainPct: (row) => row.position?.gainPct,
  day: (row) => row.stock?.changePct,
};

export function sortRows(rows: Row[], key: SortKey): Row[] {
  const bySymbol = (left: Row, right: Row) => left.entry.symbol.localeCompare(right.entry.symbol);
  if (key === 'symbol') return [...rows].sort(bySymbol);
  const value = SORT_VALUE[key];
  return [...rows].sort((left, right) => {
    const leftValue = value(left);
    const rightValue = value(right);
    if (leftValue === rightValue) return bySymbol(left, right);
    if (leftValue == null) return 1;
    if (rightValue == null) return -1;
    return rightValue - leftValue || bySymbol(left, right);
  });
}
