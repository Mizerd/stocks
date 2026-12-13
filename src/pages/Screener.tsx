import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { STOCKS } from '../../shared/catalog';
import { Compare } from '../components/screener/Compare';
import { ComparisonSelection } from '../components/screener/ComparisonSelection';
import { Filters, FundFilterPanel } from '../components/screener/Filters';
import { FundResults } from '../components/screener/FundResults';
import { ResultsTable } from '../components/screener/ResultsTable';
import { ErrorNotice, Loading, PanelTitle, Seg } from '../components/ui';
import { useT } from '../i18n';
import { useFx, useSummaries, withHistory } from '../lib/api';
import { useFormat } from '../lib/format';
import { fundCompanies, useFunds } from '../lib/funds';
import type { Sector } from '../../shared/types';
import {
  filterFunds, filterStocks, MAX_PICKS, NO_FILTERS, NO_FUND_FILTERS, parseState, PE_NO_LIMIT, SCREENER_TYPES, sortFunds, sortStocks, toSearchParams,
  type Filters as FilterValues, type FundSortKey, type ScreenerState, type SortKey,
} from '../lib/screener';
import { usePageTitle } from '../lib/usePageTitle';
import { marketName, useMarket } from '../lib/universe';

const PRESETS: Partial<FilterValues>[] = [
  { dyMin: 0.25 },
  { regions: ['EU'] },
  { sectors: ['T'], capMin: 500 },
  { regions: ['BAL'] },
];

const TEXT_SORTS: SortKey[] = ['symbol', 'name', 'sector'];
const PAGE_SIZE = 50;
// P/E and dividend yield exist for US stocks only and need each stock's own figures, so the
// catalogue's US stocks are always loaded; the rest load as their rows come into view.
const ALWAYS_LOADED = STOCKS.filter((stock) => stock.provider === 'nasdaq').map((stock) => stock.symbol);
const HISTORY_KEYS: SortKey[] = ['pe', 'dy', 'ret'];

export function Screener() {
  const { t, list, lang } = useT();
  usePageTitle(t('screener.title'));
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState(() => parseState(params));
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const { stocks: quotedStocks, failed, loading, error } = useMarket();
  const fx = useFx().data;
  const format = useFormat();

  // The URL follows the state rather than being the state: router updates are deferred,
  // which would drop keystrokes in the search field.
  useEffect(() => {
    setParams(toSearchParams(state), { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const updateScreener = (patch: Partial<ScreenerState>) => {
    setState((old) => ({ ...old, ...patch }));
    if (!('picks' in patch) && !('range' in patch)) setVisibleCount(PAGE_SIZE);
  };
  const clearFilters = () => updateScreener(NO_FILTERS);

  const sortBy = (key: SortKey) =>
    updateScreener({ sort: key, desc: key === state.sort ? !state.desc : !TEXT_SORTS.includes(key) });

  function toggleSelection(symbol: string) {
    if (state.picks.includes(symbol)) {
      updateScreener({ picks: state.picks.filter((selected) => selected !== symbol) });
    } else if (state.picks.length < MAX_PICKS) {
      updateScreener({ picks: [...state.picks, symbol] });
    }
  }

  const funds = useFunds();
  const allFunds = funds.funds ?? [];
  const foundFunds = sortFunds(filterFunds(allFunds, state.query, state), state.fsort, state.fdesc, lang);
  const showFunds = state.type === 'funds';
  const sortFundsBy = (key: FundSortKey) =>
    updateScreener({ fsort: key, fdesc: key === state.fsort ? !state.fdesc : key !== 'name' && key !== 'type' });
  const clearFundFilters = () => updateScreener({ ...NO_FUND_FILTERS, query: '' });
  const typeNames = list('screener.fund.types');

  const sortOptions = { sort: state.sort, desc: state.desc, fx, sectorName: (sector: Sector) => t(`screener.sec.${sector}`), locale: lang };
  // A yield filter can only keep Nasdaq-listed shares, so their figures are the ones loaded first.
  const candidates = state.dyMin > 0 ? quotedStocks.filter((stock) => stock.exchange === 'XNAS') : quotedStocks;
  const visibleStocks = sortStocks(filterStocks(candidates, { ...state, peMax: PE_NO_LIMIT, dyMin: 0 }, fx), sortOptions).slice(0, visibleCount);
  const summaries = useSummaries([...new Set([...ALWAYS_LOADED, ...state.picks, ...visibleStocks.map((stock) => stock.symbol)])]);
  const stocks = quotedStocks.map((stock) => withHistory(stock, summaries.get(stock.symbol)));
  const filteredStocks = sortStocks(filterStocks(stocks, state, fx), sortOptions);
  const selectedStocks = state.picks.flatMap((symbol) =>
    stocks.find((stock) => stock.symbol === symbol) ?? summaries.get(symbol) ?? [],
  );
  const missingSymbols = state.picks.filter((symbol) => !selectedStocks.some((stock) => stock.symbol === symbol));
  const needsHistory = state.peMax < PE_NO_LIMIT || state.dyMin > 0 || HISTORY_KEYS.includes(state.sort);

  const resultCount = showFunds ? foundFunds.length : filteredStocks.length;
  const searchLabel = t(showFunds ? 'screener.fund.find' : 'screener.find');
  const resultsHeader = (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 20px' }}>
      <PanelTitle>{t('screener.results')}</PanelTitle>
      <input
        className="fld"
        type="search"
        placeholder={searchLabel}
        aria-label={searchLabel}
        value={state.query}
        onChange={(event) => updateScreener({ query: event.target.value })}
        style={{ flex: '1 1 220px', maxWidth: 320, minWidth: 0 }}
      />
      <span role="status" style={{ marginLeft: 'auto', fontSize: 12.5, color: 'var(--ink2)' }}>
        {t(showFunds ? 'screener.fund.found' : 'screener.found', {
          n: format.num(resultCount, 0), total: format.num(showFunds ? allFunds.length : stocks.length, 0),
          picked: state.picks.length, max: MAX_PICKS,
        })}
      </span>
    </div>
  );
  const resultsFooter = (
    <ResultsFooter
      resultCount={resultCount}
      visibleCount={visibleCount}
      onShowMore={() => setVisibleCount(visibleCount + PAGE_SIZE)}
      emptyTitle={t(showFunds ? 'screener.fund.emptyH' : 'screener.emptyH')}
      onClear={showFunds ? clearFundFilters : clearFilters}
    />
  );

  return (
    <main className="wrap page">
      <section style={{ marginBottom: 6 }}>
        <h1 className="ser h1">{t('screener.title')}</h1>
        <div style={{ width: 'max-content', maxWidth: '100%', marginTop: 14 }}>
          <Seg
            label={t('screener.fund.show')}
            options={SCREENER_TYPES.map((value, i) => ({ value, label: typeNames[i] }))}
            value={state.type}
            onChange={(type) => updateScreener({ type, query: '' })}
          />
        </div>
        {showFunds ? (
          <p className="ser lead">{t('screener.fund.lead', { n: format.num(allFunds.length, 0) })}</p>
        ) : (
          <>
            <p className="ser lead">{t('screener.lead', { n: format.num(quotedStocks.length || STOCKS.length, 0) })}</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 18 }}>
              <span className="lbl" style={{ flexBasis: '100%' }}>{t('screener.presets')}</span>
              {list('screener.pre').map((name, i) => (
                <button key={name} className="chip" onClick={() => updateScreener({ ...NO_FILTERS, ...PRESETS[i] })}>{name}</button>
              ))}
            </div>
          </>
        )}
      </section>

      {showFunds ? (
        funds.funds === null || allFunds.length === 0 ? (
          <div className="pnl">{funds.funds === null ? <Loading height={320} /> : <ErrorNotice height={320} />}</div>
        ) : (
          <section className="scr">
            <FundFilterPanel
              filters={state}
              companies={fundCompanies(allFunds)}
              onChange={updateScreener}
              onClear={clearFundFilters}
            />
            <div className="pnl">
              {resultsHeader}
              {funds.failed.length > 0 && (
                <p style={{ margin: '6px 0 0', fontSize: 12.5, color: 'var(--ink3)' }}>
                  {t('screener.fund.partial', { list: funds.failed.map((id) => t(`stock.fund.src.${id}`)).join('; ') })}
                </p>
              )}
              <FundResults funds={foundFunds.slice(0, visibleCount)} sort={state.fsort} desc={state.fdesc} onSort={sortFundsBy} />
              {resultsFooter}
            </div>
          </section>
        )
      ) : loading || quotedStocks.length === 0 ? (
        <div className="pnl">{loading || !error ? <Loading height={320} /> : <ErrorNotice height={320} />}</div>
      ) : (
        <>
          <section className="scr">
            <Filters filters={state} onChange={updateScreener} onClear={clearFilters} />

            <div className="pnl">
              {resultsHeader}
              {failed.length > 0 && (
                <p style={{ margin: '6px 0 0', fontSize: 12.5, color: 'var(--ink3)' }}>
                  {t('common.partial', { list: failed.map(marketName).join('; ') })}
                </p>
              )}
              {needsHistory && (
                <p style={{ margin: '6px 0 0', fontSize: 12.5, color: 'var(--ink3)' }}>{t('screener.histNote', { n: format.num(summaries.size, 0) })}</p>
              )}

              <ComparisonSelection symbols={state.picks} onRemove={toggleSelection} onClear={() => updateScreener({ picks: [] })} />
              <ResultsTable
                stocks={filteredStocks.slice(0, visibleCount)}
                sort={state.sort}
                desc={state.desc}
                picks={state.picks}
                onSort={sortBy}
                onTogglePick={toggleSelection}
              />
              {resultsFooter}
            </div>
          </section>

          <section className="cols" id="comparison" tabIndex={-1} aria-label={t('screener.cmp')}>
            {missingSymbols.length > 0 && (
              <p role="status" className="pnl-note" style={{ flexBasis: '100%' }}>
                {t('screener.missingQuotes', { symbols: missingSymbols.join(', ') })}
              </p>
            )}
            <Compare
              selectedStocks={selectedStocks}
              fx={fx}
              range={state.range}
              onRange={(range) => updateScreener({ range })}
              onRemove={toggleSelection}
            />
          </section>
        </>
      )}
    </main>
  );
}

interface ResultsFooterProps {
  resultCount: number;
  visibleCount: number;
  emptyTitle: string;
  onClear(): void;
  onShowMore(): void;
}

function ResultsFooter({ resultCount, visibleCount, emptyTitle, onClear, onShowMore }: ResultsFooterProps) {
  const { t } = useT();
  const format = useFormat();
  if (resultCount === 0) {
    return (
      <div className="note" style={{ minHeight: 220 }}>
        <p className="ser note-text">{emptyTitle}</p>
        <p style={{ fontSize: 12.5 }}>{t('screener.emptyP')}</p>
        <button className="btn" onClick={onClear}>{t('screener.clear')}</button>
      </div>
    );
  }
  if (resultCount <= visibleCount) return null;
  return (
    <p style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px', margin: '14px 0 0' }}>
      <button className="btn" onClick={onShowMore}>{t('screener.more', { n: Math.min(PAGE_SIZE, resultCount - visibleCount) })}</button>
      <span style={{ fontSize: 12.5, color: 'var(--ink2)' }}>
        {t('screener.shown', { n: format.num(visibleCount, 0), total: format.num(resultCount, 0) })}
      </span>
    </p>
  );
}
