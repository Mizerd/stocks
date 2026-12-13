import { useState } from 'react';
import { Link } from 'react-router-dom';
import { INDICES, isFundSymbol } from '../../shared/catalog';
import { useListWithUndo } from '../components/AddToList';
import { Allocation } from '../components/portfolio/Allocation';
import { Dividends } from '../components/portfolio/Dividends';
import { EntryForm } from '../components/portfolio/EntryForm';
import { Holdings } from '../components/portfolio/Holdings';
import { ListTools } from '../components/portfolio/ListTools';
import { Performance } from '../components/portfolio/Performance';
import { Summary } from '../components/portfolio/Summary';
import { Toast } from '../components/Toast';
import { ErrorNotice, Loading } from '../components/ui';
import { useT } from '../i18n';
import { useFx, useSummaries, withHistory } from '../lib/api';
import { fundSummary, useFunds } from '../lib/funds';
import { useMyList } from '../lib/myList';
import { allocation, valuePortfolio } from '../lib/portfolio';
import { usePageTitle } from '../lib/usePageTitle';
import { useMarket } from '../lib/universe';

const BENCHMARK = INDICES.find((instrument) => instrument.symbol === 'NDX')!;

export function Portfolio() {
  const { t } = useT();
  usePageTitle(t('portfolio.title'));
  const myList = useMyList();
  const undoable = useListWithUndo();
  const [addingEntry, setAddingEntry] = useState(false);
  const market = useMarket();
  const fx = useFx();

  const entries = myList.entries;
  const summaries = useSummaries(entries.map((item) => item.symbol));
  const funds = useFunds();
  const stocks = [...market.stocks, ...(funds.funds ?? []).map(fundSummary)]
    .filter((stock) => entries.some((item) => item.symbol === stock.symbol))
    .map((stock) => withHistory(stock, summaries.get(stock.symbol)));
  const missing = entries.filter((item) => !stocks.some((stock) => stock.symbol === item.symbol)).map((item) => item.symbol);
  const loading = (market.loading && missing.length > 0) || (funds.funds === null && entries.some((item) => isFundSymbol(item.symbol)));
  const error = market.error;
  const empty = entries.length === 0;
  const rates = fx.data;
  const valuation = rates && !loading && !error && !empty ? valuePortfolio(entries, stocks, rates, 0) : undefined;
  const hasPositions = valuation && valuation.positions.length > 0;

  return (
    <main className="wrap page">
      <section>
        <p className="lbl" style={{ margin: '0 0 10px' }}>{t('portfolio.acctOwn')}</p>
        <h1 className="ser h1">{t('portfolio.title')}</h1>
        {empty && !addingEntry && <p className="ser lead" style={{ maxWidth: '44em' }}>{t('portfolio.empty')}</p>}
        <div className="ml-bar">
          {!addingEntry && (
            <button type="button" className="btn pri" onClick={() => setAddingEntry(true)}>{t('portfolio.add')}</button>
          )}
          <ListTools entries={myList.entries} onImport={myList.importEntries} onClear={myList.clear} />
        </div>
        <p className="ml-saved">
          {t('portfolio.savedHere')} <Link to="/about#privacy" className="link">{t('portfolio.savedHow')}</Link>
        </p>
        {addingEntry && (
          <div className="pnl" style={{ marginTop: 14 }}>
            <EntryForm
              taken={myList.entries.map((item) => item.symbol)}
              onSave={(entry) => {
                undoable.add(entry);
                setAddingEntry(false);
              }}
              onCancel={() => setAddingEntry(false)}
            />
          </div>
        )}
        {hasPositions && (
          <Summary
            valuation={valuation}
            valueNote={t('portfolio.counts', { n: valuation.positions.length, m: entries.length - valuation.positions.length })}
          />
        )}
        {valuation && missing.length > 0 && (
          <p role="status" style={{ margin: '10px 0 0', fontSize: 12.5, color: 'var(--ink3)' }}>{t('portfolio.missing', { list: missing.join(', ') })}</p>
        )}
      </section>
      {!empty && (loading || fx.loading) && <Loading height={420} />}
      {!empty && !loading && !fx.loading && !valuation && <ErrorNotice height={420} />}
      {valuation && rates && (
        <>
          {hasPositions && (
            <section className="cols">
              <Performance positions={valuation.positions} fx={rates} benchmark={BENCHMARK} />
              <Allocation slices={allocation(valuation, 0)} />
            </section>
          )}
          <Holdings
            entries={entries}
            stocks={stocks}
            valuation={valuation}
            fx={rates}
            edit={{ save: myList.add, remove: undoable.remove }}
          />
          {hasPositions && <Dividends valuation={valuation} />}
        </>
      )}
      <Toast />
    </main>
  );
}
