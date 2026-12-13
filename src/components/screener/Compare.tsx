import type { FxRates, StockSummary } from '../../../shared/types';
import { LINE_SWATCHES, ReturnChart } from '../ReturnChart';
import { Loading, Notice, PanelTitle, Seg } from '../ui';
import { useT } from '../../i18n';
import { useHistories } from '../../lib/api';
import { direction, useFormat } from '../../lib/format';
import { calculateComparison } from '../../lib/series';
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

  const lines = symbols.map((symbol, index) => ({
    symbol, label: symbol, ...series[index],
  }));
  const period = times.length
    ? t(range === '5Y' ? 'screener.comparisonWeeks' : 'screener.comparisonDates', {
        start: format.date(times[0], 'UTC'), end: format.date(times[times.length - 1], 'UTC'),
      })
    : t('screener.cmpNote');
  const summary = lines.map((line) => `${line.label} ${format.pct(line.total, 1)}`).join(', ');

  function formatX(time: number) {
    if (range === '1M') return format.dateShort(time, 'UTC');
    return format.month(time, range === '5Y');
  }

  function renderChart() {
    if (!selectedStocks.length) return <Notice height={CHART_HEIGHT}>{t('screener.cmpEmpty')}</Notice>;
    if (histories.loading) return <Loading height={CHART_HEIGHT} />;
    if (!times.length) return <Notice height={CHART_HEIGHT}>{t('common.unavailable')}</Notice>;
    return (
      <ReturnChart
        times={times}
        series={lines}
        ariaLabel={`${t('screener.chart')}, ${rangeName}: ${summary}`}
        formatX={formatX}
        xLabels={range === '5Y' ? 4 : 6}
      />
    );
  }

  return (
    <>
      <div className="pnl" style={{ flex: '999 1 600px' }}>
        <div className="pnl-head">
          <div>
            <PanelTitle>{t('screener.cmp')}</PanelTitle>
            <p className="pnl-note">{period}</p>
            {range === '1Y' && times.length > 0 && <p className="pnl-note">{t('screener.quoteMethod')}</p>}
          </div>
          <Seg
            label={t('common.rgLabel')}
            options={COMPARE_RANGES.map((value, i) => ({ value, label: rangeNames[i] }))}
            value={range}
            onChange={onRange}
          />
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 10px', marginTop: 12 }}>
          {lines.map((line, i) => (
            <span
              key={line.symbol}
              style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 36, padding: '0 2px 0 12px', border: '1px solid var(--hair)', borderRadius: 999, fontSize: 13 }}
            >
              <span aria-hidden="true" style={{ width: 20, borderTop: LINE_SWATCHES[i] }} />
              <span className="num" style={{ fontWeight: 600 }}>{line.label}</span>
              <span className={`num ${direction(line.total)}`}>{format.pct(line.total, 1)}</span>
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

        <div style={{ marginTop: 14 }}>{renderChart()}</div>
      </div>
      {selectedStocks.length > 0 && (
        <SideBySide selectedStocks={selectedStocks} fx={fx} totals={lines.map((line) => line.total)} period={period} />
      )}
    </>
  );
}
