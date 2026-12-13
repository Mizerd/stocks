import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { INDICES, shortSymbol, STOCKS } from '../../shared/catalog';
import { EXCHANGES } from '../../shared/exchanges';
import type { Listing } from '../../shared/types';
import { useT } from '../i18n';
import { direction, useFormat } from '../lib/format';
import { fundSummary, loadedFunds, withoutCompany } from '../lib/funds';
import { prefetchProps } from '../lib/prefetch';
import { searchInstruments } from '../lib/search';
import { loadedStocks, useListings } from '../lib/universe';

export function placeOf(instrument: Listing, t: (key: string) => string): string {
  if (instrument.kind === 'index') return t('common.index');
  if (instrument.kind === 'fund') return [instrument.company, shortSymbol(instrument.symbol)].filter(Boolean).join(' · ');
  return EXCHANGES[instrument.exchange].short;
}

export function symbolLabel(instrument: Listing, t: (key: string) => string): string {
  return instrument.kind === 'fund' ? t('common.fund') : shortSymbol(instrument.symbol);
}

export function useSearchable(): Listing[] {
  const universe = useListings();
  return useMemo(() => (universe && universe.length > 0 ? [...INDICES, ...universe] : [...STOCKS, ...INDICES]), [universe]);
}

export function Search({ expanded, onExpandedChange }: { expanded: boolean; onExpandedChange(expanded: boolean): void }) {
  const { t } = useT();
  const format = useFormat();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const results = searchInstruments(query, useSearchable());
  const quotes = new Map(results.length > 0 ? [...loadedStocks(), ...loadedFunds().map(fundSummary)].map((stock) => [stock.symbol, stock]) : []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes((event.target as HTMLElement).tagName);
      if (event.key === '/' && !typing) {
        event.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function openResult(instrument: Listing) {
    setQuery('');
    setOpen(false);
    input.current?.blur();
    navigate(`/stock/${instrument.symbol}`);
  }

  // Focused in the same tap that shows the field, or iOS does not raise the keyboard.
  function expandSearch() {
    flushSync(() => onExpandedChange(true));
    input.current?.focus();
  }

  function closeSearch() {
    setOpen(false);
    onExpandedChange(false);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((active + 1) % Math.max(results.length, 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((active - 1 + results.length) % Math.max(results.length, 1));
    } else if (event.key === 'Enter' && results[active]) {
      openResult(results[active]);
    } else if (event.key === 'Escape') {
      input.current?.blur();
    }
  }

  return (
    <>
      <button className="icon-btn srch-btn" aria-label={t('common.searchOpen')} aria-expanded={expanded} onClick={expandSearch}>
        <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="7" cy="7" r="4.75" style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 1.5 }} />
          <path d="M10.6 10.6L14 14" style={{ stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }} />
        </svg>
      </button>
      <label className="srch">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" style={{ flex: '0 0 auto' }}>
          <circle cx="7" cy="7" r="4.75" style={{ fill: 'none', stroke: 'var(--ink2)', strokeWidth: 1.5 }} />
          <path d="M10.6 10.6L14 14" style={{ stroke: 'var(--ink2)', strokeWidth: 1.5, strokeLinecap: 'round' }} />
        </svg>
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-expanded={open && query !== ''}
          aria-controls="search-results"
          aria-autocomplete="list"
          autoComplete="off"
          enterKeyHint="search"
          value={query}
          placeholder={t('common.search')}
          aria-label={t('common.search')}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={closeSearch}
          onKeyDown={onKeyDown}
        />
        <kbd className="srch-key" aria-hidden="true">/</kbd>
        {open && query.trim() !== '' && (
          // Keep focus in the input when a result is pressed, so the click still lands.
          <ul id="search-results" className="srch-list" role="listbox" onMouseDown={(event) => event.preventDefault()}>
            {results.length === 0 && <li><p style={{ display: 'block', color: 'var(--ink2)' }}>{t('common.noResults', { q: query.trim() })}</p></li>}
            {results.map((instrument, i) => {
              const quote = quotes.get(instrument.symbol);
              return (
                <li key={instrument.symbol} role="option" aria-selected={i === active}>
                  <Link to={`/stock/${instrument.symbol}`} className={i === active ? 'on' : ''} tabIndex={-1} onClick={() => openResult(instrument)} {...prefetchProps(instrument.symbol)}>
                    <span className="num" style={{ fontWeight: 600 }}>{symbolLabel(instrument, t)}</span>
                    <span style={{ minWidth: 0 }}>
                      <span className="clip" style={{ display: 'block' }}>{instrument.kind === 'fund' ? withoutCompany(instrument.name, instrument.company) : instrument.name}</span>
                      <span className="clip" style={{ display: 'block', fontSize: 11.5, color: 'var(--ink3)' }}>
                        {placeOf(instrument, t)}
                      </span>
                    </span>
                    {quote && (
                      <span className="num r" style={{ lineHeight: 1.35 }}>
                        <span style={{ display: 'block', whiteSpace: 'nowrap' }}>{format.price(quote.price)} <span className="cur">{quote.currency}</span></span>
                        <span className={direction(quote.changePct)} style={{ display: 'block', fontSize: 12, fontWeight: 600 }}>{format.pct(quote.changePct)}</span>
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </label>
    </>
  );
}
