import type { FxRates, StockSummary } from '../../../shared/types';
import { useEffect, useRef, useState } from 'react';
import { LINE_SWATCHES } from '../ReturnChart';
import { Loading, Notice, PanelTitle, Seg } from '../ui';
import { useT } from '../../i18n';
import { useHistories } from '../../lib/api';
import { direction, useFormat } from '../../lib/format';
import { calculateComparison, comparisonPositions } from '../../lib/series';
import { ComparisonChart } from './ComparisonChart';
import { SideBySide } from './SideBySide';
import { COMPARE_RANGES, type CompareRange } from '../../lib/screener';

const CHART_HEIGHT = 326;

interface CompareProps {
  selectedStocks: StockSummary[];
  fx: FxRates | undefined;
  range: CompareRange;
  onRange(range: CompareRange): void;
  onRemove(symbol: string): void;
}

export function Compare({ selectedStocks, fx, range, onRange, onRemove }: CompareProps) {
  const { t, list } = useT();
  const format = useFormat();
  const symbols = selectedStocks.map((stock) => stock.symbol);
  const histories = useHistories(symbols, range);
  const { times, series } = calculateComparison(histories.data ?? symbols.map(() => undefined));
  const rangeNames = list('screener.ranges');
  const rangeName = rangeNames[COMPARE_RANGES.indexOf(range)];

  const positions = comparisonPositions(times, range === '1D');
  const lines = selectedStocks.map((stock, index) => ({
    symbol: stock.symbol, label: stock.symbol, currency: stock.currency, ...series[index],
  }));
  const [expanded, setExpanded] = useState(false);
  const expandButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!expanded) return;
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus();
    const button = expandButton.current;
    return () => {
      document.body.style.overflow = '';
      button?.focus();
    };
  }, [expanded]);
  const period = formatPeriod();

  function formatPeriod() {
    if (!times.length) return t('screener.cmpNote');
    const start = times[0];
    const end = times[times.length - 1];
    if (range === '1D') {
      return t('screener.comparisonDay', {
        date: format.date(start), start: format.time(start), end: format.date(start) === format.date(end) ? format.time(end) : `${format.date(end)} ${format.time(end)}`,
      });
    }
    return t(range === '5Y' ? 'screener.comparisonWeeks' : 'screener.comparisonDates', {
      start: format.date(start, 'UTC'), end: format.date(end, 'UTC'),
    });
  }
  const unavailable = lines.filter((line) => line.total === null).map((line) => line.symbol);
  const summary = lines.map((line) => `${line.label} ${format.pct(line.total)}`).join(', ');

  function formatPoint(time: number) {
    if (range === '1D') return `${format.dateShort(time)} ${format.time(time)}`;
    return format.date(time, 'UTC');
  }

  function formatX(time: number) {
    if (range === '1D') return format.time(time);
    if (range === '1M') return format.dateShort(time, 'UTC');
    return format.month(time, range === '5Y');
  }

  function renderChart() {
    if (!selectedStocks.length) return <Notice height={CHART_HEIGHT}>{t('screener.cmpEmpty')}</Notice>;
    if (histories.loading) return <Loading height={CHART_HEIGHT} />;
    if (!times.length) {
      return <Notice height={CHART_HEIGHT}>{t(range === '1D' ? 'screener.noIntraday' : 'common.unavailable')}</Notice>;
    }
    return (
      <ComparisonChart
        times={times}
        positions={positions}
        lines={lines}
        ariaLabel={`${t('screener.chart')}, ${rangeName}: ${summary}`}
        formatX={formatX}
        formatPoint={formatPoint}
        xLabels={range === '6M' ? 6 : 10}
      />
    );
  }

  function renderPanel(inOverlay: boolean) {
    return (
      <div className="pnl" style={inOverlay ? undefined : { flex: '999 1 600px' }} inert={expanded && !inOverlay}>
        <div className="pnl-head">
          <div>
            <PanelTitle>{t('screener.cmp')}</PanelTitle>
            <p className="pnl-note">{period}</p>
            {range === '1Y' && times.length > 0 && <p className="pnl-note">{t('screener.quoteMethod')}</p>}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, maxWidth: '100%' }}>
            <Seg
              label={t('common.rgLabel')}
              options={COMPARE_RANGES.map((value, i) => ({ value, label: rangeNames[i] }))}
              value={range}
              onChange={onRange}
            />
            {inOverlay ? (
              <button ref={closeButton} type="button" className="icon-btn" style={{ flex: 'none' }} aria-label={t('screener.closeChart')} title={t('screener.closeChart')} onClick={() => setExpanded(false)}>
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }} />
                </svg>
              </button>
            ) : (
              <button ref={expandButton} type="button" className="icon-btn" style={{ flex: 'none' }} aria-label={t('screener.expandChart')} title={t('screener.expandChart')} aria-expanded={expanded} onClick={() => setExpanded(true)}>
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5L9 7M2.5 13.5L7 9" style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
                </svg>
              </button>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 10px', marginTop: 12 }}>
          {lines.map((line, i) => (
            <span
              key={line.symbol}
              style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 36, padding: '0 2px 0 12px', border: '1px solid var(--hair)', borderRadius: 999, fontSize: 13 }}
            >
              <span aria-hidden="true" style={{ width: 20, borderTop: LINE_SWATCHES[i] }} />
              <span className="num" style={{ fontWeight: 600 }}>{line.label}</span>
              <span className={`num ${direction(line.total)}`}>{format.pct(line.total)}</span>
              <button
                aria-label={`${t('screener.rmL')}: ${line.label}`}
                className="rm"
                onClick={() => onRemove(line.symbol)}
              >
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  <path d="M1.5 1.5l7 7M8.5 1.5l-7 7" style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }} />
                </svg>
              </button>
            </span>
          ))}
        </div>

        {times.length > 0 && unavailable.length > 0 && (
          <p className="pnl-note">{t('screener.missingHistory', { symbols: unavailable.join(', ') })}</p>
        )}
        <div style={{ marginTop: 14 }}>{renderChart()}</div>
      </div>
    );
  }

  return (
    <>
      {renderPanel(false)}
      {expanded && (
        <div className="hm-full comparison-full" role="dialog" aria-modal="true" aria-label={t('screener.cmp')} onKeyDown={(event) => event.key === 'Escape' && setExpanded(false)}>
          {renderPanel(true)}
        </div>
      )}
      {selectedStocks.length > 0 && (
        <SideBySide selectedStocks={selectedStocks} fx={fx} totals={lines.map((line) => line.total)} period={period} />
      )}
    </>
  );
}
