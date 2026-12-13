import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { shortSymbol } from '../../shared/catalog';
import { EXCHANGES } from '../../shared/exchanges';
import type { Listing, StockSummary } from '../../shared/types';
import { AddToList, useListWithUndo } from '../components/AddToList';
import { EntryForm } from '../components/portfolio/EntryForm';
import { FundPage } from '../components/fund/FundPage';
import { AboutCompany } from '../components/stock/AboutCompany';
import { AnalystView } from '../components/stock/AnalystView';
import { KeyFigures } from '../components/stock/KeyFigures';
import { Peers } from '../components/stock/Peers';
import { PriceChart } from '../components/stock/PriceChart';
import { Quarters } from '../components/stock/Quarters';
import { ExtendedLine, QuoteLive } from '../components/stock/QuoteLive';
import { Returns } from '../components/stock/Returns';
import { Upcoming } from '../components/stock/Upcoming';
import { ErrorNotice, Loading, Notice } from '../components/ui';
import { useT } from '../i18n';
import { aboutPath, chartRange, fetchJson, historyPath, prefetchStock, upcomingPath, useDetail, useFx, useUpcoming } from '../lib/api';
import { direction, useFormat } from '../lib/format';
import { similarStocks } from '../lib/market';
import { hasPosition } from '../lib/portfolio';
import { BENCHMARK } from '../lib/returns';
import { useInstrument, useMarket } from '../lib/universe';
import { usePageTitle } from '../lib/usePageTitle';

function UnknownStock({ symbol }: { symbol: string }) {
  const { t } = useT();
  usePageTitle(symbol);
  return (
    <main className="wrap page">
      <Notice height={260}>{t('stock.unknown', { symbol })}</Notice>
      <p style={{ textAlign: 'center' }}><Link to="/screener" className="btn">{t('stock.toScreener')}</Link></p>
    </main>
  );
}

function HeroPrice({ summary }: { summary: StockSummary }) {
  const format = useFormat();
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '8px 12px', marginTop: 14 }}>
      <span style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
        <span className="num hero-price">{format.price(summary.price)}</span>
        <span style={{ fontSize: 13, color: 'var(--ink3)' }}>{summary.currency}</span>
      </span>
      <span className={`num bdg ${direction(summary.changePct)}`} style={{ fontSize: 15, minWidth: 0 }}>
        {format.signed(summary.change)} ({format.pct(summary.changePct)})
      </span>
      <QuoteLive summary={summary} />
      <ExtendedLine summary={summary} />
    </div>
  );
}

function StockPage({ instrument }: { instrument: Listing }) {
  const { t, lang } = useT();
  const { data: detail, error, loading } = useDetail(instrument.symbol);
  const { data: upcoming } = useUpcoming(instrument.symbol);
  const isStock = instrument.kind === 'stock';
  const [editingPosition, setEditingPosition] = useState(false);
  const myList = useListWithUndo();
  const entry = myList.entries.find((item) => item.symbol === instrument.symbol);
  const market = useMarket();
  const fx = useFx().data;
  const peers = isStock ? similarStocks(instrument, market.stocks, fx) : [];
  const compareTo = `/screener?pick=${encodeURIComponent(instrument.symbol)}`;
  usePageTitle(`${instrument.name} (${shortSymbol(instrument.symbol)})`);

  useEffect(() => {
    if (!isStock) return;
    const benchmark = BENCHMARK[instrument.region];
    const histories = (['1Y', '5Y'] as const).flatMap((range) => [historyPath(instrument.symbol, range), historyPath(benchmark, range)]);
    for (const path of [aboutPath(instrument.symbol, lang), upcomingPath(instrument.symbol), ...histories]) fetchJson(path).catch(() => undefined);
  }, [instrument, isStock, lang]);

  useEffect(() => {
    try {
      sessionStorage.setItem('lastStock', instrument.symbol);
    } catch {
      // Storage can be blocked; the page works without it.
    }
  }, [instrument.symbol]);

  return (
    <main className="wrap page">
      <section className="st-head">
        <div style={{ minWidth: 0 }}>
          <p className="lbl" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, margin: '0 0 10px' }}>
            <span className="num st-sym">{shortSymbol(instrument.symbol)}</span>
            <span>{EXCHANGES[instrument.exchange].short} · {instrument.sector ? t(`stock.sec.${instrument.sector}`) : t('common.index')}</span>
          </p>
          <h1 className="ser h1">{instrument.name}</h1>
          {detail ? <HeroPrice summary={detail.summary} /> : <div style={{ height: 62 }} />}
        </div>
        {isStock && (
          <div className="st-acts">
            <button type="button" className="btn pri" aria-expanded={editingPosition} onClick={() => setEditingPosition(!editingPosition)}>
              {t(entry && hasPosition(entry) ? 'portfolio.editPosition' : 'portfolio.addPosition')}
            </button>
            <AddToList symbol={instrument.symbol} />
            <Link className="btn" to={compareTo}>{t('stock.cmp')}</Link>
          </div>
        )}
      </section>

      {editingPosition && (
        <section className="pnl">
          <EntryForm
            positionStock={instrument}
            entry={entry}
            taken={[]}
            onSave={(position) => {
              myList.add(position);
              setEditingPosition(false);
            }}
            onCancel={() => setEditingPosition(false)}
          />
        </section>
      )}

      <section className="st-top">
        <PriceChart instrument={instrument} quote={detail?.summary} />
        <aside className="side">
          <section className="pnl">
            {detail ? <KeyFigures summary={detail.summary} /> : loading ? <Loading height={300} /> : error && <ErrorNotice height={300} />}
          </section>
          {detail?.analysts && <AnalystView analysts={detail.analysts} summary={detail.summary} />}
          {detail && upcoming && <Upcoming upcoming={upcoming} summary={detail.summary} />}
        </aside>
      </section>

      {isStock && detail && (
        <section className="cols">
          <section className="pnl st-perf" style={{ flex: '5 1 520px' }}>
            <Returns instrument={instrument} price={detail.summary.price} />
            {detail.quarterlyRevenue.length + detail.quarterlyEps.length > 0 && <Quarters detail={detail} />}
          </section>
          <section className="pnl" style={{ flex: '2 1 340px' }}>
            <AboutCompany detail={detail} />
          </section>
        </section>
      )}

      {peers.length > 0 && <Peers instrument={instrument} peers={peers} compareTo={compareTo} />}
    </main>
  );
}

export function Stock() {
  const { symbol = '' } = useParams();
  const { search } = useLocation();
  const [params] = useSearchParams();
  const { listing: instrument, loading } = useInstrument(symbol);

  useEffect(() => {
    prefetchStock(symbol, chartRange(params));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol]);

  if (loading) return <main className="wrap page"><Loading height={420} /></main>;
  if (!instrument) return <UnknownStock symbol={symbol} />;
  if (instrument.symbol !== symbol) return <Navigate replace to={`/stock/${instrument.symbol}${search}`} />;
  if (instrument.kind === 'fund') return <FundPage key={instrument.symbol} instrument={instrument} />;
  return <StockPage key={instrument.symbol} instrument={instrument} />;
}
