import { seriesPath, yOf } from '../lib/chart';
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
}

export function ReturnChart({ times, series, ariaLabel, formatX, xLabels = 6 }: ReturnChartProps) {
  const format = useFormat();

  const values = series.flatMap((line) => line.values).filter((value) => value !== null);
  let min = Math.min(0, ...values);
  let max = Math.max(0, ...values);
  if (max - min < 1) {
    min = -5;
    max = 5;
  }
  const padding = (max - min) * 0.1;
  const scale = { min: min - padding, max: max + padding };
  const ticks = niceTicks(scale.min, scale.max, 5);
  const decimals = ticks.length > 1 && ticks[1] - ticks[0] < 1 ? 1 : 0;
  const gridPath = ticks.filter((value) => value !== 0).map((value) => `M0 ${yOf(value, scale, HEIGHT).toFixed(1)}H${WIDTH}`).join('');

  const last = times.length - 1;
  const labelCount = Math.min(xLabels, times.length);
  const labelIndexes = Array.from({ length: labelCount }, (_, i) => Math.round(((i + 0.5) / labelCount) * last));

  return (
    <div>
      <div style={{ display: 'flex', gap: AXIS_GAP }}>
        <div
          role="img"
          aria-label={ariaLabel}
          className="plot-rc"
          style={{ position: 'relative', flex: 1, minWidth: 0, borderBottom: '1px solid var(--ink3)' }}
        >
          <svg
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            preserveAspectRatio="none"
            width="100%"
            height="100%"
            aria-hidden="true"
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
                d={seriesPath(line.values, scale, WIDTH, HEIGHT)}
                style={{ strokeWidth: times.length > DENSE_POINTS ? 1.5 : 2, ...LINE_STYLES[i % LINE_STYLES.length] }}
              />
            ))}
          </svg>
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
        {labelIndexes.map((index) => (
          <span
            key={index}
            style={{ position: 'absolute', left: `${last > 0 ? (index / last) * 100 : 50}%`, transform: 'translateX(-50%)', whiteSpace: 'nowrap' }}
          >
            {formatX(times[index])}
          </span>
        ))}
      </div>
    </div>
  );
}
