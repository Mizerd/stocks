import { Link } from 'react-router-dom';
import { shortSymbol } from '../../../shared/catalog';
import type { StockSummary } from '../../../shared/types';
import { useT } from '../../i18n';
import { direction, useFormat } from '../../lib/format';
import { prefetchProps } from '../../lib/prefetch';
import { Badge, Loading, PanelTitle, Sparkline } from '../ui';

interface HighlightsProps {
  title: string;
  more: { to: string; label: string };
  stocks: StockSummary[];
  loading?: boolean;
}

export function Highlights({ title, more, stocks, loading = false }: HighlightsProps) {
  const { t, list } = useT();
  const format = useFormat();
  const heads = list('screener.heads');
  return (
    <section className="pnl">
      <div className="pnl-head">
        <PanelTitle>{title}</PanelTitle>
        <Link to={more.to} className="link">{more.label}</Link>
      </div>
      {loading && stocks.length === 0 ? (
        <Loading height={200} />
      ) : (
        <div className="scroll-x" style={{ marginTop: 10 }}>
          <div className="qt">
            <div className="lbl tbl-head qt-hl">
              <span>{t('overview.cSym')}</span>
              <span>{t('overview.cName')}</span>
              <span>{t('overview.cDay')}</span>
              <span className="r">{t('overview.cPrice')}</span>
              <span className="r">{t('overview.cChg')}</span>
              <span className="r">{t('overview.cVol')}</span>
              <span className="r c-cap">{heads[5]}</span>
              <span className="r c-1y">{heads[8]}</span>
            </div>
            {stocks.map((stock) => (
              <Link key={stock.symbol} to={`/stock/${stock.symbol}`} className="row tbl-row qt-hl" {...prefetchProps(stock.symbol)}>
                <span className="num c-sym" style={{ fontWeight: 600 }}>{shortSymbol(stock.symbol)}</span>
                <span className="clip c-name">{stock.name}</span>
                <span className="c-spark"><Sparkline values={stock.spark} change={stock.spark[stock.spark.length - 1] - stock.spark[0]} /></span>
                <span className="num r c-price">
                  {format.price(stock.price)} <span className="cur">{stock.currency}</span>
                </span>
                <span className="r c-chg"><Badge value={stock.changePct} /></span>
                <span className="num r c-vol" style={{ fontSize: 12.5, color: 'var(--ink2)' }}>{format.big(stock.volume)}</span>
                <span className="num r c-cap" style={{ fontSize: 12.5, color: 'var(--ink2)' }}>{format.big(stock.marketCap)}</span>
                <span className={`num r c-1y ${direction(stock.return1Y)}`} style={{ fontSize: 12.5 }}>{format.pct(stock.return1Y, 1)}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
