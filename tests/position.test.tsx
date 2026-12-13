import { stock } from './stock';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { EntryForm } from '../src/components/portfolio/EntryForm';
import { validatePosition } from '../src/lib/myList';

vi.mock('../src/settings', () => ({ useSettings: () => ({ lang: 'en' }) }));

describe('position entry', () => {
  it('allows watching without either number and explains the rule before submission', () => {
    expect(validatePosition('', ' ')).toMatchObject({ required: false, errors: {} });
    const markup = renderToStaticMarkup(<EntryForm taken={[]} onCancel={vi.fn()} onSave={vi.fn()} />);
    expect(markup).toContain('Enter both quantity and buy price');
    expect(markup).not.toContain('role="alert"');
  });

  it('locks the selected stock and currency and cannot save an empty position as a watch', () => {
    const apple = stock({ symbol: 'AAPL', name: 'Apple' });
    const markup = renderToStaticMarkup(
      <EntryForm positionStock={apple} taken={[]} onCancel={vi.fn()} onSave={vi.fn()} />,
    );
    expect(markup).toContain('AAPL');
    expect(markup).toContain('Buy price per share, USD');
    expect(markup).not.toContain('combobox');
    expect(markup.match(/required=""/g)).toHaveLength(2);
    expect(validatePosition('', '', true).errors).toEqual({
      quantity: 'portfolio.missingQuantity', buyPrice: 'portfolio.missingPrice',
    });
  });

  it('immediately requires the other field in either order', () => {
    expect(validatePosition('', '180').errors).toEqual({ quantity: 'portfolio.missingQuantity' });
    expect(validatePosition('3', '').errors).toEqual({ buyPrice: 'portfolio.missingPrice' });
    const markup = renderToStaticMarkup(
      <EntryForm entry={{ symbol: 'AAPL', quantity: 3 }} taken={[]} onCancel={vi.fn()} onSave={vi.fn()} />,
    );
    expect(markup.match(/required=""/g)).toHaveLength(2);
    expect(markup).toContain('Enter the buy price per share as well.');
  });

  it('rejects nonpositive and invalid inputs and accepts local decimal separators', () => {
    for (const invalid of ['0', '-1', 'abc', '9'.repeat(400)]) {
      expect(validatePosition(invalid, invalid).errors).toEqual({ quantity: 'portfolio.eNum', buyPrice: 'portfolio.eNum' });
    }
    expect(validatePosition('3', '180,50')).toEqual({ required: true, quantity: 3, buyPrice: 180.5, errors: {} });
  });
});
