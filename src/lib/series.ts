import type { Candle, History } from '../../shared/types';
import { returnsPct } from './indicators';

export function alignCloses(histories: (History | undefined)[]) {
  const visible = histories.map((history) => history?.candles.slice(history.warmup) ?? []);
  const { times, aligned } = alignCandles(visible);
  return { times, closes: aligned.map((candles) => candles.map((candle) => candle.c)) };
}

// Use the last known close on days when only some exchanges traded.
function alignCandles(series: Candle[][], end = Infinity) {
  const loaded = series.filter((candles) => candles.length > 0);
  const start = Math.max(...loaded.map((candles) => candles[0].t));
  const dates = new Set<number>();
  for (const candles of loaded) {
    for (const { t } of candles) {
      if (t >= start && t <= end) dates.add(t);
    }
  }
  const times = [...dates].sort((a, b) => a - b);
  const aligned = series.map((candles) => {
    if (!candles.length) return [];
    let index = 0;
    return times.map((time) => {
      while (index + 1 < candles.length && candles[index + 1].t <= time) index++;
      return candles[index];
    });
  });
  return { times, aligned };
}

export interface ComparisonSeries {
  points: Candle[];
  values: (number | null)[];
  total: number | null;
}

export function calculateComparison(histories: (History | undefined)[]) {
  const visible = histories.map((history) => {
    if (!history) return [];
    const candles = history.candles.slice(history.warmup).filter((candle) =>
      Number.isFinite(candle.t) && Number.isFinite(candle.c) && candle.c > 0,
    );
    return candles.length >= 2 ? candles : [];
  });

  // Stop at the earliest final close. Extending a stale series would imply a flat return.
  const end = Math.min(...visible.map((candles) => candles.at(-1)?.t ?? Infinity));
  const { times, aligned } = alignCandles(visible, end);
  const series = aligned.map((points): ComparisonSeries => {
    if (times.length < 2 || !points.length || points[points.length - 1].t <= times[0]) {
      return { points: [], values: times.map(() => null), total: null };
    }
    const values = returnsPct(points.map((point) => point.c));
    return { points, values, total: values[values.length - 1] };
  });
  return { times: times.length < 2 ? [] : times, series };
}

export function comparisonPositions(times: number[], intraday: boolean): number[] {
  const last = times.length - 1;
  if (last < 1) return [];
  if (!intraday) return times.map((_, index) => index / last);
  const duration = times[last] - times[0];
  return times.map((time) => (time - times[0]) / duration);
}
