import { useRef, type ReactNode } from 'react';
import { usePlotWidth } from '../lib/usePlotWidth';
import { runs, seriesPath, spread, yOf, type Scale } from '../lib/chart';
import { useFormat } from '../lib/format';
import { niceTicks } from '../lib/indicators';

const WIDTH = 1000;
const HEIGHT = 300;
const AXIS_WIDTH = 56;
const AXIS_GAP = 10;
const DENSE_POINTS = 300;

const LINE_STYLES = [
  { stroke: 'var(--ink)' },
  { stroke: 'var(--brass)' },
  { stroke: 'var(--ink)', strokeDasharray: '7 4' },
  { stroke: 'var(--brass)', strokeDasharray: '2 4' },
];

export const LINE_SWATCHES = [
  '2px solid var(--ink)',
  '2px solid var(--brass)',
  '2px dashed var(--ink)',
  '2px dotted var(--brass)',
];

interface ReturnChartProps {
  times: number[];
  series: { label: string; values: (number | null)[] }[];
  ariaLabel: string;
  formatX(time: number): string;
  xLabels?: number;
  positions?: number[];
  renderOverlay?(scale: Scale): ReactNode;
}

function pricePath(values: (number | null)[], positions: number[], scale: Scale) {
  const segments = runs(values, (index) => positions[index] * WIDTH, (value) => yOf(value, scale, HEIGHT));
  return segments.map((points) => 'M' + points.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')).join('');
}

export function ReturnChart({ times, series, ariaLabel, formatX, xLabels = 6, positions, renderOverlay }: ReturnChartProps) {
  const plot = useRef<HTMLDivElement>(null);
  const width = usePlotWidth(plot);
  const format = useFormat();

  const values = series.flatMap((line) => line.values).filter((value) => value !== null);
  let min = Math.min(0, ...values);
  let max = Math.max(0, ...values);
  if (min === max || (!positions && max - min < 1)) {
    min = -5;
    max = 5;
  }
  const padding = (max - min) * 0.1;
  const scale = { min: min - padding, max: max + padding };
  const ticks = niceTicks(scale.min, scale.max, 5);
  const tickStep = ticks.length > 1 ? ticks[1] - ticks[0] : 1;
  const decimals = Math.min(4, Math.max(0, -Math.floor(Math.log10(tickStep) + 1e-8)));
  const gridPath = ticks.filter((value) => value !== 0).map((value) => `M0 ${yOf(value, scale, HEIGHT).toFixed(1)}H${WIDTH}`).join('');

  const last = times.length - 1;
  const labelCount = Math.min(xLabels, times.length, Math.max(2, Math.floor(width / 68)));
  const labelIndexes = spread(times.length, labelCount);
  let previousLabel = -Infinity;
  const labels = labelIndexes.filter((index) => {
    const left = (positions?.[index] ?? index / last) * width;
    if (left - previousLabel < 56) return false;
    previousLabel = left;
    return true;
  });

  return (
    <div className="return-chart">
      <div className="return-plot" style={{ display: 'flex', gap: AXIS_GAP }}>
        <div
          ref={plot}
          className="plot-rc"
          style={{ position: 'relative', flex: 1, minWidth: 0, borderBottom: '1px solid var(--ink3)' }}
        >
          <svg
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            preserveAspectRatio="none"
            width="100%"
            height="100%"
            role="img"
            aria-label={ariaLabel}
            style={{ position: 'absolute', inset: 0, display: 'block' }}
          >
            <path d={gridPath} style={{ fill: 'none', stroke: 'var(--hair)', strokeWidth: 1, vectorEffect: 'non-scaling-stroke' }} />
            <path
              d={`M0 ${yOf(0, scale, HEIGHT).toFixed(1)}H${WIDTH}`}
              style={{ fill: 'none', stroke: 'var(--ink3)', strokeWidth: 1, vectorEffect: 'non-scaling-stroke' }}
            />
            {series.map((line, i) => (
              <path
                key={line.label}
                className="sl"
                d={positions ? pricePath(line.values, positions, scale) : seriesPath(line.values, scale, WIDTH, HEIGHT)}
                style={{ strokeWidth: times.length > DENSE_POINTS ? 1.5 : 2, ...LINE_STYLES[i % LINE_STYLES.length] }}
              />
            ))}
          </svg>
          {renderOverlay?.(scale)}
        </div>
        <div className="num plot-rc" style={{ position: 'relative', flex: 'none', width: AXIS_WIDTH, fontSize: 11, color: 'var(--ink3)' }}>
          {ticks.map((value) => (
            <span
              key={value}
              style={{ position: 'absolute', left: 4, top: `${yOf(value, scale, 100)}%`, transform: 'translateY(-50%)', whiteSpace: 'nowrap' }}
            >
              {format.pct(value, decimals)}
            </span>
          ))}
        </div>
      </div>
      <div
        className="num"
        style={{ position: 'relative', height: 20, margin: `6px ${AXIS_WIDTH + AXIS_GAP}px 0 0`, fontSize: 11, color: 'var(--ink3)' }}
      >
        {labels.map((index) => (
          <span
            key={index}
            style={{
              position: 'absolute', left: `${(positions?.[index] ?? index / last) * 100}%`,
              transform: index === 0 ? undefined : 'translateX(-50%)', whiteSpace: 'nowrap',
            }}
          >
            {formatX(times[index])}
          </span>
        ))}
      </div>
    </div>
  );
}
