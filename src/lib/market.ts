import { EXCHANGES, isCurrentQuote, latestSession, sessionState } from '../../shared/exchanges';
import type { ExchangeId, FxRates, Listing, Sector, StockSummary } from '../../shared/types';
import { toEur } from './api';

// The overview groups consumer staples with consumer discretionary, in a single sector.
export type OverviewSector = Exclude<Sector, 'S'>;

export interface SectorMove {
  sector: OverviewSector;
  changePct: number;
  count: number;
}

export function sectorMoves(stocks: StockSummary[]): SectorMove[] {
  const groups = new Map<OverviewSector, number[]>();
  for (const stock of stocks) {
    if (!stock.sector) continue;
    const key = stock.sector === 'S' ? 'D' : stock.sector;
    const moves = groups.get(key) ?? [];
    moves.push(stock.changePct);
    groups.set(key, moves);
  }
  return [...groups.entries()]
    .map(([sector, moves]) => ({ sector, count: moves.length, changePct: moves.reduce((sum, move) => sum + move, 0) / moves.length }))
    .sort((a, b) => b.count - a.count);
}

// 0..100 mood gauge: 60% breadth (advancers minus decliners), 40% average move capped at 2%.
export function barometer(stocks: StockSummary[]): number | null {
  if (stocks.length === 0) return null;
  const advancers = stocks.filter((stock) => stock.changePct > 0).length;
  const decliners = stocks.filter((stock) => stock.changePct < 0).length;
  const breadth = (advancers - decliners) / stocks.length;
  const average = stocks.reduce((sum, stock) => sum + stock.changePct, 0) / stocks.length;
  const move = Math.max(-1, Math.min(1, average / 2));
  return Math.round(50 + 30 * breadth + 20 * move);
}

export function turnoverEur(stock: StockSummary, fx: FxRates | undefined): number | null {
  if (stock.volume == null) return null;
  return toEur(stock.volume * stock.price, stock.currency, fx);
}

export const anyMarketOpen = (now: Date) => Object.values(EXCHANGES).some((exchange) => sessionState(exchange, now).isOpen);

// Stocks quoted in their exchange's latest session. Others carry an earlier session's close
// (the US list outside its live top), which must not be mixed into today's moves.
export function currentStocks(stocks: StockSummary[], now: Date): StockSummary[] {
  const opens = new Map<ExchangeId, number>();
  return stocks.filter((stock) => {
    if (!opens.has(stock.exchange)) opens.set(stock.exchange, latestSession(EXCHANGES[stock.exchange], now).opens.getTime());
    return Date.parse(stock.time) >= opens.get(stock.exchange)!;
  });
}

export const dayMove = (stock: StockSummary, now: Date) =>
  isCurrentQuote(EXCHANGES[stock.exchange], stock.time, now) ? stock.changePct : null;

export type PeerReason = 'sectorExchange' | 'sectorRegion' | 'exchange';
const PEER_ORDER: PeerReason[] = ['sectorExchange', 'sectorRegion', 'exchange'];

export interface Peer {
  stock: StockSummary;
  reason: PeerReason;
}

function peerReason(instrument: Listing, stock: StockSummary): PeerReason | null {
  if (stock.symbol === instrument.symbol) return null;
  if (stock.sector === instrument.sector && stock.exchange === instrument.exchange) return 'sectorExchange';
  if (stock.sector === instrument.sector && stock.region === instrument.region) return 'sectorRegion';
  return stock.exchange === instrument.exchange ? 'exchange' : null;
}

export function similarStocks(instrument: Listing, stocks: StockSummary[], fx: FxRates | undefined, count = 5): Peer[] {
  const size = (stock: StockSummary) => (stock.marketCap !== null ? toEur(stock.marketCap, stock.currency, fx) : null) ?? turnoverEur(stock, fx) ?? 0;
  return stocks
    .flatMap((stock) => {
      const reason = peerReason(instrument, stock);
      return reason ? [{ stock, reason, size: size(stock) }] : [];
    })
    .sort((a, b) => PEER_ORDER.indexOf(a.reason) - PEER_ORDER.indexOf(b.reason) || b.size - a.size)
    .slice(0, count)
    .map(({ stock, reason }) => ({ stock, reason }));
}
