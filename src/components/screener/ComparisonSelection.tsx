import { useT } from '../../i18n';

interface ComparisonSelectionProps {
  symbols: string[];
  onRemove(symbol: string): void;
  onClear(): void;
}

export function ComparisonSelection({ symbols, onRemove, onClear }: ComparisonSelectionProps) {
  const { t } = useT();
  if (!symbols.length) return null;

  return (
    <div className="comparison-selection" role="group" aria-label={t('screener.cmp')}>
      {symbols.map((symbol) => (
        <button key={symbol} className="chip on" aria-label={`${t('screener.rmL')}: ${symbol}`} onClick={() => onRemove(symbol)}>
          {symbol} <span aria-hidden="true">×</span>
        </button>
      ))}
      <button className="link" onClick={onClear}>{t('screener.clearComparison')}</button>
      <a className="btn pri" href="#comparison">{t('screener.viewChart', { count: symbols.length })}</a>
    </div>
  );
}
