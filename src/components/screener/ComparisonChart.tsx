import { useT } from '../../i18n';
import { yOf, type Scale } from '../../lib/chart';
import { direction, useFormat } from '../../lib/format';
import type { ComparisonSeries } from '../../lib/series';
import { useChartSelection } from '../../lib/useChartSelection';
import { LINE_SWATCHES, ReturnChart } from '../ReturnChart';

export interface ComparisonLine extends ComparisonSeries {
  symbol: string;
  label: string;
  currency: string;
}

interface ComparisonChartProps {
  times: number[];
  positions: number[];
  lines: ComparisonLine[];
  ariaLabel: string;
  xLabels: number;
  formatX(time: number): string;
  formatPoint(time: number): string;
}

function changeBetween(line: ComparisonLine, from: number, to: number): number | null {
  const start = line.points[from];
  const end = line.points[to];
  if (!start || !end || line.values[to] === null) return null;
  return (end.c / start.c - 1) * 100;
}

export function ComparisonChart({ times, positions, lines, ariaLabel, xLabels, formatX, formatPoint }: ComparisonChartProps) {
  const { t } = useT();
  const format = useFormat();
  const selection = useChartSelection(positions, Infinity);
  const { hover, anchor } = selection;
  const active = hover ?? anchor;
  const measuring = hover !== null && anchor !== null && hover !== anchor;
  const from = measuring ? Math.min(hover, anchor) : null;
  const to = measuring ? Math.max(hover, anchor) : null;

  function renderReadout() {
    if (active === null) {
      return (
        <>
          <span className="sel-hint by-mouse">{t('common.selHint')}</span>
          <span className="sel-hint by-touch">{t('common.selHintTouch')}</span>
        </>
      );
    }
    return <span className="sr">{renderValues(active)}</span>;
  }

  function renderValues(active: number) {
    return (
      <>
        <span style={{ fontWeight: 600 }}>
          {from !== null && to !== null ? `${formatPoint(times[from])} → ${formatPoint(times[to])}` : formatPoint(times[active])}
        </span>
        {lines.map((line, index) => {
          const point = line.points[active];
          const change = from !== null && to !== null ? changeBetween(line, from, to) : line.values[active];
          return (
            <span key={line.symbol} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span aria-hidden="true" style={{ width: 14, borderTop: LINE_SWATCHES[index] }} />
              <span style={{ fontWeight: 600 }}>{line.label}</span>
              {!measuring && point && line.values[active] !== null && <span>{format.price(point.c)} {line.currency}</span>}
              <span className={direction(change)}>{format.pct(change)}</span>
            </span>
          );
        })}
      </>
    );
  }

  function renderMarker(index: number, pinned: boolean, scale: Scale) {
    const left = `${positions[index] * 100}%`;
    const kind = pinned ? ' pinned' : '';
    return (
      <>
        <span className={`sel-line${kind}`} style={{ left }} />
        {lines.map((line) => {
          const value = line.values[index];
          if (value === null || value === undefined) return null;
          return <span key={line.symbol} className={`sel-dot${kind}`} style={{ left, top: `${yOf(value, scale, 100)}%` }} />;
        })}
      </>
    );
  }

  function renderTooltip(scale: Scale) {
    if (active === null) return null;
    const x = positions[active] * 100;
    const dots = lines.map((line) => line.values[active]).filter((value) => value !== null && value !== undefined);
    const averageTop = dots.length ? dots.reduce((sum, value) => sum + yOf(value, scale, 100), 0) / dots.length : 50;
    const top = Math.min(85, Math.max(15, averageTop));
    const side = x > 55 ? { right: `calc(${100 - x}% + 14px)` } : { left: `calc(${x}% + 14px)` };
    return <div className="num comparison-tip" data-corner={x > 50 ? 'left' : 'right'} style={{ ...side, top: `${top}%` }}>{renderValues(active)}</div>;
  }

  function renderOverlay(scale: Scale) {
    return (
      <div
        tabIndex={0}
        role="group"
        aria-label={`${ariaLabel}. ${t('common.selMark')}`}
        className="sel-layer"
        {...selection.handlers}
      >
        <div aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
          {from !== null && to !== null && (
            <span className="sel-span" style={{ left: `${positions[from] * 100}%`, width: `${(positions[to] - positions[from]) * 100}%` }} />
          )}
          {anchor !== null && renderMarker(anchor, true, scale)}
          {hover !== null && hover !== anchor && renderMarker(hover, false, scale)}
          {renderTooltip(scale)}
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="num sel-readout comparison-readout" aria-live="polite">{renderReadout()}</div>
      <ReturnChart
        times={times}
        positions={positions}
        series={lines}
        ariaLabel={ariaLabel}
        formatX={formatX}
        xLabels={xLabels}
        renderOverlay={renderOverlay}
      />
    </>
  );
}
