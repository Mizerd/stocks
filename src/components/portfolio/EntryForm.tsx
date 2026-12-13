import { useId, useState, type FormEvent } from 'react';
import { findInstrument } from '../../../shared/catalog';
import type { Listing } from '../../../shared/types';
import { useT } from '../../i18n';
import { isDate, NOTE_MAX, validatePosition, type ListEntry } from '../../lib/myList';
import { useListings } from '../../lib/universe';
import { symbolLabel } from '../Search';
import { StockPicker } from './StockPicker';

interface Props {
  positionStock?: Listing;
  entry?: ListEntry;
  taken: string[];
  onSave(entry: ListEntry): void;
  onCancel(): void;
}

type Errors = Partial<Record<'stock' | 'quantity' | 'buyPrice' | 'buyDate', string>>;

const today = () => new Date().toLocaleDateString('en-CA');

export function EntryForm({ positionStock, entry, taken, onSave, onCancel }: Props) {
  const { t } = useT();
  const id = useId();
  const listings = useListings();
  const [pickedStock, setPickedStock] = useState<Listing | undefined>();
  // An edited entry's stock may only be known once the universe has loaded.
  const selectedStock = positionStock ?? pickedStock ?? (entry && findInstrument(entry.symbol, listings ?? []));
  const [quantity, setQuantity] = useState(entry?.quantity?.toString() ?? '');
  const [buyPrice, setBuyPrice] = useState(entry?.buyPrice?.toString() ?? '');
  const [buyDate, setBuyDate] = useState(entry?.buyDate ?? '');
  const [note, setNote] = useState(entry?.note ?? '');
  const [submitted, setSubmitted] = useState(false);
  const position = validatePosition(quantity, buyPrice, !!positionStock);
  const errors: Errors = { ...position.errors };
  if (submitted && !selectedStock) errors.stock = 'portfolio.eStock';
  if (buyDate && (!isDate(buyDate) || buyDate > today())) errors.buyDate = 'portfolio.eDate';

  const showPositionErrors = submitted || !!quantity.trim() || !!buyPrice.trim();
  const visibleErrors: Errors = showPositionErrors ? errors : { stock: errors.stock, buyDate: errors.buyDate };

  function saveEntry(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (!selectedStock || Object.keys(errors).length > 0) return;

    const saved: ListEntry = { symbol: selectedStock.symbol };
    if (position.quantity && position.buyPrice) {
      saved.quantity = position.quantity;
      saved.buyPrice = position.buyPrice;
    }
    if (buyDate) saved.buyDate = buyDate;
    if (note.trim()) saved.note = note.trim();
    onSave(saved);
  }

  function fieldError(field: keyof Errors) {
    return visibleErrors[field] && <p id={`${id}-${field}-err`} className="ef-err" role="alert">{t(visibleErrors[field])}</p>;
  }

  function descriptionIds(field: keyof Errors) {
    const ids = [];
    if (field === 'quantity' || field === 'buyPrice') ids.push(`${id}-hint`);
    if (visibleErrors[field]) ids.push(`${id}-${field}-err`);
    return ids.join(' ') || undefined;
  }

  const optional = <span className="ef-opt">{t('portfolio.optional')}</span>;
  const positionLabel = position.required ? <span className="ef-opt">{t('portfolio.required')}</span> : optional;

  return (
    <form className="ef" noValidate onSubmit={saveEntry}>
      <p className="ef-hint" id={`${id}-hint`}>{t(positionStock ? 'portfolio.positionRequired' : 'portfolio.positionHint')}</p>
      <div className="ef-f ef-stock">
        {selectedStock ? (
          <>
            <span className="lbl">{t('portfolio.fStock')}</span>
            <p className="ef-picked">
              <span className="num" style={{ fontWeight: 600 }}>{symbolLabel(selectedStock, t)}</span>
              <span className="clip">{selectedStock.name}</span>
              {!positionStock && !entry && <button type="button" className="link ef-change" onClick={() => setPickedStock(undefined)}>{t('portfolio.change')}</button>}
            </p>
          </>
        ) : (
          <>
            <label className="lbl" htmlFor={`${id}-stock`}>{t('portfolio.fStock')}</label>
            <StockPicker id={`${id}-stock`} exclude={taken} invalid={!!visibleErrors.stock} describedBy={descriptionIds('stock')} onPick={setPickedStock} />
          </>
        )}
        {fieldError('stock')}
      </div>
      <div className="ef-f">
        <label className="lbl" htmlFor={`${id}-qty`}>{t('portfolio.fQty')} {positionLabel}</label>
        <input
          id={`${id}-qty`} autoFocus={!!positionStock} className="fld num" type="text" inputMode="decimal" required={position.required} autoComplete="off"
          value={quantity} aria-invalid={!!visibleErrors.quantity} aria-describedby={descriptionIds('quantity')}
          onChange={(event) => setQuantity(event.target.value)}
        />
        {fieldError('quantity')}
      </div>
      <div className="ef-f">
        <label className="lbl" htmlFor={`${id}-price`}>{t('portfolio.fPrice')}{selectedStock && `, ${selectedStock.currency}`} {positionLabel}</label>
        <input
          id={`${id}-price`} className="fld num" type="text" inputMode="decimal" required={position.required} autoComplete="off"
          value={buyPrice} aria-invalid={!!visibleErrors.buyPrice} aria-describedby={descriptionIds('buyPrice')}
          onChange={(event) => setBuyPrice(event.target.value)}
        />
        {fieldError('buyPrice')}
      </div>
      <div className="ef-f">
        <label className="lbl" htmlFor={`${id}-date`}>{t('portfolio.fDate')} {optional}</label>
        <input
          id={`${id}-date`} className="fld num" type="date" max={today()}
          value={buyDate} aria-invalid={!!visibleErrors.buyDate} aria-describedby={descriptionIds('buyDate')}
          onChange={(event) => setBuyDate(event.target.value)}
        />
        {fieldError('buyDate')}
      </div>
      <div className="ef-f ef-note">
        <label className="lbl" htmlFor={`${id}-note`}>{t('portfolio.fNote')} {optional}</label>
        <input id={`${id}-note`} className="fld" type="text" maxLength={NOTE_MAX} autoComplete="off" value={note} onChange={(event) => setNote(event.target.value)} />
      </div>
      <div className="ef-btns">
        <button type="submit" className="btn pri">{t(entry || positionStock ? 'portfolio.save' : 'portfolio.addBtn')}</button>
        <button type="button" className="btn" onClick={onCancel}>{t('common.cancel')}</button>
      </div>
    </form>
  );
}
