import { useEffect, useState } from 'react';
import { EXCHANGES, zonedParts } from '../../shared/exchanges';
import type { HeatmapMeta } from '../../shared/heatmap';
import { icbSector, SECTOR_ICB } from '../../shared/icb';
import type { FxRates, Market, Region, Sector, StockSummary } from '../../shared/types';
import { fetchJson, toEur } from './api';
import { turnoverEur } from './market';
import { treemap } from './treemap';

const REGION_MARKETS: Record<Region, Market[]> = { US: ['us'], EU: ['nordic', 'euronext'], BAL: ['baltic'] };

export const regionPending = (region: Region, pending: Market[]) => REGION_MARKETS[region].some((market) => pending.includes(market));
export const regionFailed = (region: Region, failed: Market[]) => REGION_MARKETS[region].every((market) => failed.includes(market));

export type Step = 'none' | 'flat' | 'u1' | 'u2' | 'u3' | 'u4' | 'u5' | 'u6' | 'd1' | 'd2' | 'd3' | 'd4' | 'd5' | 'd6';
export type SizeBy = 'cap' | 'traded' | 'equal';
export type Tier = 'xl' | 'l' | 'm' | 's';

// Bin edges of the colour scale in percent, the same for every region and day.
export const EDGES = [0.25, 0.5, 1, 2, 3];

export function colourStep(changePct: number, volume: number | null): Step {
  if (volume === 0) return 'none';
  const move = Math.round(changePct * 100) / 100;
  if (move === 0) return 'flat';
  const level = EDGES.filter((edge) => Math.abs(move) >= edge).length + 1;
  return `${move > 0 ? 'u' : 'd'}${level}` as Step;
}

export interface BoardTile {
  stock: StockSummary;
  weight: number;
  // Market value: USD on the US board, EUR elsewhere.
  value: number | null;
  currency: string;
  traded: number | null;
  industry: string;
  logo?: string;
  logoRatio?: number;
  logoMode?: 'badge';
  step: Step;
}
export interface BoardIndustry { key: string; weight: number; tiles: BoardTile[] }
export interface BoardSector { sector: Sector; weight: number; changePct: number | null; industries: BoardIndustry[] }
export interface Board {
  sectors: BoardSector[];
  shown: number;
  total: number;
  unsized: number;
  sessionTime: string | null;
  sessionDay: string | null;
}

const byWeight = <T extends { weight: number }>(a: T, b: T) => b.weight - a.weight;

function buildSector(sector: Sector, groups: Map<string, BoardTile[]>): BoardSector {
  const totalWeight = (items: { weight: number }[]) => items.reduce((sum, item) => sum + item.weight, 0);
  const industries = [...groups].map(([key, tiles]) => ({
    key, tiles: tiles.sort(byWeight), weight: totalWeight(tiles),
  })).sort(byWeight);
  const traded = industries.flatMap((industry) => industry.tiles).filter((tile) => tile.step !== 'none');
  const weightedChange = traded.reduce((sum, tile) => sum + tile.weight * tile.stock.changePct, 0);
  const changePct = traded.length ? weightedChange / totalWeight(traded) : null;
  return { sector, weight: totalWeight(industries), changePct, industries };
}

export function buildBoard(stocks: StockSummary[], meta: HeatmapMeta | null, fx: FxRates | undefined, sizeBy: SizeBy, limit: number): Board {
  const candidates = stocks.flatMap((stock) => {
    const info = meta?.stocks[stock.symbol];
    const industry = info?.industry ?? (stock.sector && SECTOR_ICB[stock.sector]);
    if (info?.secondary || !industry) return [];
    const isUsStock = stock.region === 'US';
    const value = isUsStock ? stock.marketCap : info?.shares ? toEur(info.shares * stock.price, stock.currency, fx) : null;
    const traded = turnoverEur(stock, fx);
    const weight = sizeBy === 'cap' ? value : sizeBy === 'traded' ? traded : 1;
    return [{ stock, value, traded, weight, industry, logo: info?.logo, logoRatio: info?.logoRatio, logoMode: info?.logoMode, currency: isUsStock ? 'USD' : 'EUR', rank: value ?? traded ?? 0 }];
  });
  const sized = candidates.filter((candidate) => candidate.weight !== null);
  const shown = sized
    .filter((candidate): candidate is typeof candidate & { weight: number } => candidate.weight! > 0)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit);

  const sectors = new Map<Sector, Map<string, BoardTile[]>>();
  for (const item of shown) {
    const sector = icbSector(item.industry) ?? item.stock.sector!;
    const industries = sectors.get(sector) ?? new Map<string, BoardTile[]>();
    const tiles = industries.get(item.industry) ?? [];
    tiles.push({ ...item, step: colourStep(item.stock.changePct, item.stock.volume) });
    industries.set(item.industry, tiles);
    sectors.set(sector, industries);
  }
  const boardSectors = [...sectors].map(([sector, groups]) => buildSector(sector, groups)).sort(byWeight);
  const latest = shown.reduce<StockSummary | null>((max, { stock }) => (!max || stock.time > max.time ? stock : max), null);
  return {
    sectors: boardSectors,
    shown: shown.length,
    total: candidates.length,
    unsized: candidates.length - sized.length,
    sessionTime: latest?.time ?? null,
    sessionDay: latest ? zonedParts(new Date(latest.time), EXCHANGES[latest.exchange].timezone).day : null,
  };
}

export interface Box { x: number; y: number; w: number; h: number }
export interface Placed {
  sectors: (Box & { sector: BoardSector; head: number })[];
  industries: (Box & { industry: BoardIndustry; label: boolean })[];
  tiles: (Box & { tile: BoardTile; tier: Tier })[];
  height: number;
}

export const STACK_BELOW = 560;
const half = (n: number) => Math.round(n * 2) / 2;

function tileSize(w: number, h: number): Tier {
  if (w >= 110 && h >= 80) return 'xl';
  if (w >= 56 && h >= 34) return 'l';
  if (w >= 30 && h >= 16) return 'm';
  return 's';
}

// treemap() needs a box with room and weights above zero.
function split<T extends { weight: number }>(items: T[], box: Box): (Box & { item: T })[] {
  const kept = items.filter((item) => item.weight > 0 && Number.isFinite(item.weight));
  if (kept.length === 0 || !(box.w > 0 && box.h > 0)) return [];
  return treemap(kept.map((item) => item.weight), box.w, box.h).map((rectangle, i) => ({ x: box.x + rectangle.x, y: box.y + rectangle.y, w: rectangle.w, h: rectangle.h, item: kept[i] }));
}

const inset = (box: Box, by: number): Box => ({ x: box.x + by, y: box.y + by, w: Math.max(0, box.w - 2 * by), h: Math.max(0, box.h - 2 * by) });

export function layoutBoard(board: Board, width: number, stacked: boolean, height?: number): Placed {
  const placed: Placed = { sectors: [], industries: [], tiles: [], height: 0 };
  if (!(width > 0) || board.sectors.length === 0) return placed;
  const totalWeight = board.sectors.reduce((sum, sector) => sum + sector.weight, 0);
  let sectorBoxes: (Box & { item: BoardSector })[];
  if (stacked) {
    let y = 0;
    sectorBoxes = board.sectors.map((sector) => {
      const h = 44 + Math.max(64, Math.round((sector.weight / totalWeight) * width * 1.8));
      const box = { x: 0, y, w: width, h, item: sector };
      y += h;
      return box;
    });
    placed.height = y;
  } else {
    placed.height = Math.round(height ?? Math.min(720, Math.max(420, 0.56 * width)));
    sectorBoxes = split(board.sectors, { x: 0, y: 0, w: width, h: placed.height });
  }

  for (const { item: sector, ...outer } of sectorBoxes) {
    const box = inset(outer, 2);
    const head = box.w < 60 || box.h < 40 ? 0 : stacked ? 44 : 18;
    placed.sectors.push({ ...roundBox(box), sector, head });
    const area = { x: box.x + 1, y: box.y + head + 1, w: box.w - 2, h: box.h - head - 2 };
    for (const { item: industry, ...industryBox } of split(sector.industries, area)) {
      const inner = inset(industryBox, 1);
      const label = sector.industries.length > 1 && inner.w >= 90 && inner.h >= 60;
      placed.industries.push({ ...roundBox(inner), industry, label });
      const tilesArea = { ...inner, y: inner.y + (label ? 14 : 0), h: inner.h - (label ? 14 : 0) };
      for (const { item: tile, ...tileBox } of split(industry.tiles, tilesArea)) {
        placed.tiles.push({ ...roundBox(tileBox), tile, tier: tileSize(tileBox.w, tileBox.h) });
      }
    }
  }
  return placed;
}

const roundBox = ({ x, y, w, h }: Box): Box => ({ x: half(x), y: half(y), w: half(w), h: half(h) });

let metaRequest: Promise<HeatmapMeta | null> | undefined;

// The heatmap's static data, once per visit: undefined while it loads, null if it is missing.
export function useHeatmapMeta(): HeatmapMeta | null | undefined {
  const [meta, setMeta] = useState<HeatmapMeta | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    metaRequest ??= fetchJson<HeatmapMeta>('/data/heatmap.json').then((metadata) => (metadata?.stocks ? metadata : null), () => null);
    metaRequest.then((metadata) => alive && setMeta(metadata));
    return () => {
      alive = false;
    };
  }, []);
  return meta;
}

