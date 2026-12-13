import type { Candle, History } from '../../shared/types';
import { returnsPct } from './indicators';

export function alignCloses(histories: (History | undefined)[]) {
  const visible = histories.map((history) => history?.candles.slice(history.warmup) ?? []);
  return alignVisibleCloses(visible);
}

// Use the last known close on days when only some exchanges traded.
function alignVisibleCloses(series: Candle[][], end = Infinity) {
  const loaded = series.filter((candles) => candles.length > 0);
  const start = Math.max(...loaded.map((candles) => candles[0].t));
  const dates = new Set<number>();
  for (const candles of loaded) {
    for (const { t } of candles) {
      if (t >= start && t <= end) dates.add(t);
    }
  }
  const times = [...dates].sort((a, b) => a - b);
  const closes = series.map((candles) => {
    if (!candles.length) return [];
    let index = 0;
    return times.map((time) => {
      while (index + 1 < candles.length && candles[index + 1].t <= time) index++;
      return candles[index].c;
    });
  });
  return { times, closes };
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
  const { times, closes } = alignVisibleCloses(visible, end);
  if (times.length < 2) return { times: [], series: histories.map(() => ({ values: [], total: null })) };

  const series = closes.map((prices, index) => {
    const hasLaterClose = visible[index].some(({ t }) => t > times[0] && t <= end);
    const values = hasLaterClose ? returnsPct(prices) : times.map(() => null);
    return { values, total: values.at(-1) ?? null };
  });
  return { times, series };
}
