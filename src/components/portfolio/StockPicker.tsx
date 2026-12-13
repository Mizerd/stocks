import { useState } from 'react';
import type { Listing } from '../../../shared/types';
import { useT } from '../../i18n';
import { searchInstruments } from '../../lib/search';
import { placeOf, symbolLabel, useSearchable } from '../Search';

interface Props {
  id: string;
  exclude: string[];
  invalid: boolean;
  describedBy?: string;
  onPick(instrument: Listing): void;
}

export function StockPicker({ id, exclude, invalid, describedBy, onPick }: Props) {
  const { t } = useT();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const results = searchInstruments(query, useSearchable()).filter((listing) => listing.kind !== 'index' && !exclude.includes(listing.symbol));
  const open = query.trim() !== '';

  function onKeyDown(event: React.KeyboardEvent) {
    if (!open) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((active + step + results.length) % Math.max(results.length, 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (results[active]) onPick(results[active]);
    } else if (event.key === 'Escape') {
      setQuery('');
    }
  }

  return (
    <div className="pick">
      <input
        id={id}
        className="fld"
        type="search"
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-invalid={invalid}
        aria-describedby={describedBy}
        autoComplete="off"
        autoFocus
        value={query}
        placeholder={t('portfolio.fStockPh')}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      {open && (
        <ul id={`${id}-list`} className="srch-list pick-list" role="listbox">
          {results.length === 0 && <li><p style={{ display: 'block', color: 'var(--ink2)' }}>{t('common.noResults', { q: query.trim() })}</p></li>}
          {results.map((instrument, i) => (
            <li key={instrument.symbol} role="option" aria-selected={i === active}>
              <button type="button" className={i === active ? 'on' : ''} tabIndex={-1} onClick={() => onPick(instrument)}>
                <span className="num" style={{ fontWeight: 600 }}>{symbolLabel(instrument, t)}</span>
                <span className="clip">{instrument.name}</span>
                <span className="clip" style={{ fontSize: 11.5, color: 'var(--ink3)' }}>{placeOf(instrument, t)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
