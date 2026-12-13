export function sma(values: number[], period: number): (number | null)[] {
  const averages: (number | null)[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    averages.push(i >= period - 1 ? sum / period : null);
  }
  return averages;
}

export interface Band {
  upper: number;
  lower: number;
}

export function bollinger(values: number[], period = 20, width = 2): (Band | null)[] {
  const mean = sma(values, period);
  return values.map((_, i) => {
    const average = mean[i];
    if (average === null) return null;
    let variance = 0;
    for (let j = i - period + 1; j <= i; j++) variance += (values[j] - average) ** 2;
    const standardDeviation = Math.sqrt(variance / period);
    return { upper: average + width * standardDeviation, lower: average - width * standardDeviation };
  });
}

// RSI uses simple sums of gains and losses over the window.
export function rsi(values: number[], period = 14): (number | null)[] {
  return values.map((_, i) => {
    if (i < period) return null;
    let gains = 0;
    let losses = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const change = values[j] - values[j - 1];
      if (change > 0) gains += change;
      else losses -= change;
    }
    if (losses === 0) return gains === 0 ? 50 : 100;
    return 100 - 100 / (1 + gains / losses);
  });
}

export function drawable(values: unknown[], share = 0.5): boolean {
  const count = values.filter((value) => value !== null).length;
  return count >= 2 && count >= values.length * share;
}

// Axis ticks on a step of 1, 2, 5 or 10 x 10^n, about `target` of them.
export function niceTicks(min: number, max: number, target = 6): number[] {
  if (!(max > min)) return [min];
  const rough = (max - min) / target;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((multiplier) => multiplier * power).find((candidate) => candidate >= rough * (1 - 1e-9)) ?? 10 * power;
  const ticks: number[] = [];
  for (let tick = Math.ceil(min / step) * step; tick <= max + step * 1e-9; tick += step) ticks.push(Number(tick.toPrecision(12)));
  return ticks;
}

export function returnsPct(values: number[]): number[] {
  return values.map((value) => (value / values[0] - 1) * 100);
}
