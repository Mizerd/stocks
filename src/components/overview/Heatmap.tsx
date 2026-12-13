import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { HeatmapMeta } from '../../../shared/heatmap';
import type { FxRates, Market, Region, StockSummary } from '../../../shared/types';
import { useT } from '../../i18n';
import { buildBoard, layoutBoard, regionFailed, regionPending, STACK_BELOW, useHeatmapMeta, type SizeBy } from '../../lib/heatmap';
import { useFormat } from '../../lib/format';
import { currentStocks } from '../../lib/market';
import { Loading, Notice, PanelTitle, Seg } from '../ui';
import { Board } from './heatmap/Board';
import { Legend } from './heatmap/Legend';

const REGIONS: Region[] = ['US', 'EU', 'BAL'];
const SIZES: SizeBy[] = ['cap', 'traded', 'equal'];
const LIMIT: Record<Region, number> = { US: 500, EU: 300, BAL: Infinity };
const PHONE_LIMIT = 150;
const SIZE_LABEL: Record<SizeBy, string> = { cap: 'sizeCap', traded: 'sizeTraded', equal: 'sizeEqual' };

function remembered<T extends string>(key: string, allowed: T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key) as T;
    return allowed.includes(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode: the choice lasts for this visit.
  }
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

export function Heatmap({ stocks, pending, failed, fx }: { stocks: StockSummary[]; pending: Market[]; failed: Market[]; fx: FxRates | undefined }) {
  const [region, setRegion] = useState(() => remembered<Region>('heatmapRegion', REGIONS, 'US'));
  const [sizeBy, setSizeBy] = useState(() => remembered<SizeBy>('heatmapSize', SIZES, 'cap'));
  const [expanded, setExpanded] = useState(false);
  const expandButton = useRef<HTMLButtonElement>(null);
  const meta = useHeatmapMeta();

  const current = useMemo(() => {
    const today = currentStocks(stocks, new Date());
    return REGIONS.flatMap((regionId) => {
      const fresh = today.filter((stock) => stock.region === regionId);
      return fresh.length > 0 ? fresh : stocks.filter((stock) => stock.region === regionId);
    });
  }, [stocks]);
  const shown = region;

  useEffect(() => {
    if (!expanded) return;
    document.body.style.overflow = 'hidden';
    const button = expandButton.current;
    return () => {
      document.body.style.overflow = '';
      button?.focus();
    };
  }, [expanded]);

  const panel = (inOverlay: boolean) => (
    <Panel
      stocks={current}
      loading={regionPending(shown, pending)}
      failed={regionFailed(shown, failed)}
      meta={meta}
      fx={fx}
      region={shown}
      sizeBy={sizeBy}
      onRegion={(regionId) => {
        remember('heatmapRegion', regionId);
        setRegion(regionId);
      }}
      onSize={(size) => {
        remember('heatmapSize', size);
        setSizeBy(size);
      }}
      expanded={inOverlay}
      open={expanded}
      onExpand={setExpanded}
      expandButton={inOverlay ? undefined : expandButton}
    />
  );
  return (
    <>
      <section className="pnl" inert={expanded}>{panel(false)}</section>
      {expanded && (
        <div className="hm-full" role="dialog" aria-modal="true" onKeyDown={(event) => event.key === 'Escape' && setExpanded(false)}>
          {panel(true)}
        </div>
      )}
    </>
  );
}

interface PanelProps {
  stocks: StockSummary[];
  loading: boolean;
  failed: boolean;
  meta: HeatmapMeta | null | undefined;
  fx: FxRates | undefined;
  region: Region;
  sizeBy: SizeBy;
  onRegion(region: Region): void;
  onSize(size: SizeBy): void;
  expanded: boolean;
  open: boolean;
  onExpand(open: boolean): void;
  expandButton?: RefObject<HTMLButtonElement | null>;
}

function Panel({ stocks, loading, failed, meta, fx, region, sizeBy, onRegion, onSize, expanded, open, onExpand, expandButton }: PanelProps) {
  const { t } = useT();
  const format = useFormat();
  const noteId = useId();
  const [ref, width] = useWidth();
  const close = useRef<HTMLButtonElement>(null);
  const stacked = width < STACK_BELOW;
  const limit = stacked && !expanded ? PHONE_LIMIT : LIMIT[region];
  // Without share counts, Europe and the Baltics fall back to the value traded.
  const size = sizeBy === 'cap' && region !== 'US' && meta === null ? 'traded' : sizeBy;
  const ready = !loading && meta !== undefined && (fx !== undefined || size === 'equal');

  const board = useMemo(
    () => buildBoard(stocks.filter((stock) => stock.region === region), meta ?? null, fx, size, limit),
    [stocks, region, meta, fx, size, limit],
  );
  const height = expanded && !stacked ? Math.max(320, window.innerHeight - 230) : undefined;
  const placed = useMemo(() => layoutBoard(board, width, stacked, height), [board, width, stacked, height]);

  useEffect(() => {
    if (expanded) close.current?.focus();
  }, [expanded]);

  const sharesDays = region === 'EU' ? [meta?.sharesAsOf.nordic, meta?.sharesAsOf.euronext] : [meta?.sharesAsOf.baltic];
  const sharesDay = sharesDays.filter(Boolean).sort()[0];
  const day = (iso: string) => `${iso}T12:00:00Z`;
  const note = [
    board.sessionDay && t('heatmap.session', { d: format.weekdayDate(board.sessionDay) }),
    size === 'equal' ? t('heatmap.noteEqual') : size === 'traded' ? t('heatmap.noteTraded') : region === 'US' ? t('heatmap.noteCapUs') : t('heatmap.noteCap'),
    size === 'cap' && region !== 'US' && sharesDay && t('heatmap.sharesAsOf', { d: format.date(day(sharesDay), 'UTC') }),
    board.shown < board.total && t('heatmap.shown', { n: format.num(board.shown, 0), total: format.num(board.total, 0) }),
    board.unsized > 0 && t('heatmap.unsized', { k: format.num(board.unsized, 0) }),
    placed.tiles.some((p) => p.tier === 'xl' && p.tile.logo) && t('heatmap.logos'),
  ].filter(Boolean).join(' ');

  return (
    <>
      <div className="pnl-head hm-bar">
        <PanelTitle>{t('heatmap.title')}</PanelTitle>
        <div className="hm-controls">
          <Seg
            label={t('heatmap.region')}
            value={region}
            onChange={onRegion}
            options={REGIONS.map((regionId) => ({ value: regionId, label: t(`screener.reg.${regionId}`) }))}
          />
          <Seg label={t('heatmap.size')} value={sizeBy} onChange={onSize} options={SIZES.map((size) => ({ value: size, label: t(`heatmap.${SIZE_LABEL[size]}`) }))} />
        </div>
        {expanded ? (
          <button ref={close} type="button" className="icon-btn" aria-label={t('heatmap.close')} title={t('heatmap.close')} onClick={() => onExpand(false)}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }} />
            </svg>
          </button>
        ) : (
          <button ref={expandButton} type="button" className="icon-btn" aria-label={t('heatmap.expand')} title={t('heatmap.expand')} aria-expanded={open} onClick={() => onExpand(true)}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5L9 7M2.5 13.5L7 9" style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
            </svg>
          </button>
        )}
      </div>
      <div ref={ref} className="hm-board">
        {!ready ? (
          <Loading height={420} />
        ) : board.total === 0 ? (
          <Notice height={420}>{t(failed ? 'heatmap.failed' : 'heatmap.empty')}</Notice>
        ) : (
          width > 0 && <Board placed={placed} width={width} region={region} noteId={noteId} />
        )}
      </div>
      <Legend />
      <p id={noteId} className="pnl-note">{note}</p>
    </>
  );
}
