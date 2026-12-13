import { shortSymbol } from '../../../shared/catalog';
import { EXCHANGES } from '../../../shared/exchanges';
import type { FxRates, StockSummary } from '../../../shared/types';
import { useT } from '../../i18n';
import { direction, useFormat } from '../../lib/format';
import { capEur } from '../../lib/screener';

interface Cell {
  text: string;
  className?: string;
  bold?: boolean;
}

function markBest(cells: Cell[], values: (number | null)[], preference: 'high' | 'low'): Cell[] {
  const known = values.filter((value) => value !== null);
  if (known.length < 2) return cells;
  const best = preference === 'high' ? Math.max(...known) : Math.min(...known);
  return cells.map((cell, i) => ({ ...cell, bold: values[i] === best }));
}

interface SideBySideProps {
  selectedStocks: StockSummary[];
  fx: FxRates | undefined;
  totals: (number | null)[];
  period: string;
}

export function SideBySide({ selectedStocks, fx, totals, period }: SideBySideProps) {
  const { t, list } = useT();
  const format = useFormat();
  const columns = `minmax(104px, 1fr) repeat(${selectedStocks.length}, minmax(76px, 1fr))`;

  const figures = (formatCell: (stock: StockSummary) => string) =>
    selectedStocks.map((stock): Cell => ({ text: formatCell(stock), className: 'num' }));
  function signedFigures(values: (number | null)[], decimals: number) {
    const cells = values.map((value) => ({ text: format.pct(value, decimals), className: `num ${direction(value)}` }));
    return markBest(cells, values, 'high');
  }

  const rows: Cell[][] = [
    selectedStocks.map((stock) => ({ text: EXCHANGES[stock.exchange].short })),
    selectedStocks.map((stock) => ({ text: stock.currency })),
    figures((stock) => format.price(stock.price)),
    signedFigures(selectedStocks.map((stock) => stock.changePct), 2),
    markBest(figures((stock) => format.big(stock.marketCap)), selectedStocks.map((stock) => capEur(stock, fx)), 'high'),
    markBest(figures((stock) => format.num(stock.pe, 1)), selectedStocks.map((stock) => stock.pe), 'low'),
    markBest(figures((stock) => format.plainPct(stock.dividendYield)), selectedStocks.map((stock) => stock.dividendYield), 'high'),
    signedFigures(totals, 1),
    figures((stock) => format.price(stock.low52)),
    figures((stock) => format.price(stock.high52)),
  ];
  const labels = list('screener.mk');

  return (
    <div className="pnl" style={{ flex: '1 1 430px' }}>
      <h2 className="ser pnl-title" style={{ marginBottom: 10 }}>{t('screener.side')}</h2>
      <div className="scroll-x">
        <div style={{ minWidth: 104 + 84 * selectedStocks.length }}>
          <div className="num" style={{ display: 'grid', gridTemplateColumns: columns, gap: 8, padding: '8px 0', borderBottom: '1px solid var(--hair)', fontWeight: 600 }}>
            <span className="sbs-k" />
            {selectedStocks.map((stock) => (
              <span key={stock.symbol} style={{ textAlign: 'right' }}>{shortSymbol(stock.symbol)}</span>
            ))}
          </div>
          {rows.map((cells, i) => (
            <div
              key={labels[i]}
              style={{ display: 'grid', gridTemplateColumns: columns, alignItems: 'baseline', gap: 8, padding: '9px 0', borderBottom: '1px solid var(--hair)' }}
            >
              <span className="sbs-k" style={{ color: 'var(--ink2)', alignSelf: 'stretch' }}>{labels[i]}</span>
              {cells.map((cell, j) => (
                <span key={selectedStocks[j].symbol} className={cell.className} style={{ fontSize: 13, textAlign: 'right', fontWeight: cell.bold ? 600 : 400 }}>
                  {cell.text}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
      <p style={{ margin: '10px 0 0', fontSize: 12.5, color: 'var(--ink3)' }}>{period}. {t('screener.sideNote')}</p>
    </div>
  );
}
