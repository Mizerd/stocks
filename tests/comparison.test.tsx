import { ComparisonSelection } from '../src/components/screener/ComparisonSelection';
import { parseState, toSearchParams } from '../src/lib/screener';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Compare } from '../src/components/screener/Compare';
import { useHistories } from '../src/lib/api';
import { calculateComparison, comparisonPositions } from '../src/lib/series';
import { history, stock } from './stock';

vi.mock('../src/settings', () => ({ useSettings: () => ({ lang: 'en' }) }));
vi.mock('../src/lib/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/lib/api')>(),
  useHistories: vi.fn(),
}));

describe('comparison price returns', () => {
  it('keeps every intraday observation at its actual time and identifies carried prices', () => {
    const { times, series } = calculateComparison([
      history([[0, 100], [60, 110], [240, 125]]), history([[0, 80], [120, 90], [240, 100]]),
    ]);
    expect(comparisonPositions(times, true)).toEqual([0, 0.25, 0.5, 1]);
    expect(series[0].points.map((point) => point.t)).toEqual([0, 60, 60, 240]);
    expect(series[1].points.map((point) => point.c)).toEqual([80, 80, 90, 100]);
    expect(series.map((line) => line.total)).toEqual([25, 25]);
  });

  it('round-trips the one-day range without changing the new comparison default', () => {
    const state = parseState(new URLSearchParams('pick=AAPL,GOOGL&range=1D'));
    expect(state.range).toBe('1D');
    expect(parseState(toSearchParams(state))).toEqual(state);
    expect(parseState(new URLSearchParams()).range).toBe('1Y');
  });

  it('uses the overlap, excludes warm-up bars and carries closes across holidays only inside it', () => {
    const { times, series } = calculateComparison([
      history([[1, 10], [2, 20], [4, 25], [5, 50]]),
      history([[1, 30], [2, 40], [3, 50], [4, 30]], 1),
    ]);
    expect(times).toEqual([2, 3, 4]);
    expect(series).toMatchObject([
      { values: [0, 0, 25], total: 25 },
      { values: [0, 25, -25], total: -25 },
    ]);
  });

  it('keeps unavailable columns in place without shortening valid histories', () => {
    const { series } = calculateComparison([
      undefined, history([[2, 40]]), history([[1, 100], [3, 150]]), history([[2, 0], [3, 100]]),
    ]);
    expect(series.map((line) => line.total)).toEqual([null, null, 50, null]);
    expect(series[0].values).toEqual([null, null]);
  });

  it('skips invalid observations and does not invent a return for a series with no trades in the overlap', () => {
    const { times, series } = calculateComparison([
      history([[1, 100], [2, NaN], [3, 125], [4, 0]]),
      history([[1, 20], [5, 40]]),
    ]);
    expect(times).toEqual([1, 3]);
    expect(series[0].total).toBe(25);
    expect(series[1].total).toBeNull();
  });

  it('reports no return when the histories overlap by one day or less', () => {
    for (const start of [2, 3]) {
      const result = calculateComparison([history([[1, 10], [2, 20]]), history([[start, 10], [4, 20]])]);
      expect(result.times).toEqual([]);
      expect(result.series.map((line) => line.total)).toEqual([null, null]);
    }
  });

  it('offers hover inspection and an enlarge control on the comparison chart', () => {
    vi.mocked(useHistories).mockReturnValue({
      loading: false, error: undefined, data: [history([[1, 100], [2, 125]]), history([[1, 50], [2, 40]])],
    });
    const markup = renderToStaticMarkup(
      <Compare selectedStocks={[stock({ symbol: 'AAPL' }), stock({ symbol: 'GOOGL' })]} range="1D" fx={undefined} onRange={vi.fn()} onRemove={vi.fn()} />,
    );
    expect(markup).toContain('class="sel-layer"');
    expect(markup).toContain('aria-label="Enlarge comparison chart"');
    expect(markup).toContain('>1D<');
  });

  it('uses the chart endpoint for the legend and statistics, never the annual quote metric', () => {
    vi.mocked(useHistories).mockReturnValue({
      loading: false, error: undefined, data: [history([[1, 100], [2, 125]]), undefined],
    });
    const selectedStocks = [stock({ symbol: 'AAPL', return1Y: 87 }), stock({ symbol: 'MSFT', return1Y: 91 })];
    const markup = renderToStaticMarkup(
      <Compare selectedStocks={selectedStocks} range="1Y" fx={undefined} onRange={vi.fn()} onRemove={vi.fn()} />,
    );
    expect(markup).toContain('AAPL +25.00%, MSFT —');
    expect(markup.match(/>\+25\.00%<\/span>/g)).toHaveLength(2);
    expect(markup).not.toMatch(/87\.0%|91\.0%/);
  });
});

describe('comparison selection', () => {
  it('starts empty and preserves explicit picks and cleared links', () => {
    expect(parseState(new URLSearchParams()).picks).toEqual([]);
    expect(parseState(new URLSearchParams('pick=none')).picks).toEqual([]);
    const state = parseState(new URLSearchParams('pick=MSFT&pick=AAPL,MSFT&q=apple'));
    expect(state.picks).toEqual(['MSFT', 'AAPL']);
    expect(toSearchParams({ ...state, picks: [] }).toString()).toBe('q=apple');
  });

  it('links to the graph with the current count only when stocks are selected', () => {
    const selection = (symbols: string[]) => renderToStaticMarkup(
      <ComparisonSelection symbols={symbols} onRemove={vi.fn()} onClear={vi.fn()} />,
    );
    expect(selection([])).toBe('');
    expect(selection(['AAPL', 'MSFT'])).toContain('href="#comparison">View chart (2)');
    expect(selection(['MSFT'])).toContain('View chart (1)');
  });

  it('shows every selected symbol and a separate clear action', () => {
    const markup = renderToStaticMarkup(
      <ComparisonSelection symbols={['AAPL', 'IGN1L.VS']} onRemove={vi.fn()} onClear={vi.fn()} />,
    );
    expect(markup).toContain('Remove from comparison: AAPL');
    expect(markup).toContain('Remove from comparison: IGN1L.VS');
    expect(markup).toContain('Clear comparison');
  });
});
