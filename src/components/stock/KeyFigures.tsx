import type { ReactNode } from 'react';
import type { StockSummary } from '../../../shared/types';
import { useT } from '../../i18n';
import { DASH, useFormat } from '../../lib/format';
import { rangePosition } from '../../lib/returns';
import { LeaderRow } from './LeaderRow';

interface RangeProps {
  label: string;
  low: number;
  high: number;
  position: number;
  note?: ReactNode;
}

function RangeBar({ label, low, high, position, note }: RangeProps) {
  const format = useFormat();
  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '0 10px' }}>
        <span className="lbl">{label}</span>
        <span style={{ fontSize: 12, color: 'var(--ink2)' }}>{note}</span>
      </div>
      <div aria-hidden="true" style={{ position: 'relative', height: 18, marginTop: 4 }}>
        <span style={{ position: 'absolute', left: 0, right: 0, top: 7, height: 4, borderRadius: 2, background: 'var(--sel)', boxShadow: 'inset 0 0 0 1px var(--hair)' }} />
        <span className="rng-dot" style={{ left: `${position}%` }} />
      </div>
      <div className="num" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 2, fontSize: 12 }}>
        <span>{format.price(low)}</span>
        <span>{format.price(high)}</span>
      </div>
    </div>
  );
}

export function KeyFigures({ summary }: { summary: StockSummary }) {
  const { t } = useT();
  const format = useFormat();
  const stock = summary;
  const money = (text: string) => `${text} ${stock.currency}`;
  const dayPosition = stock.low !== null && stock.high !== null ? rangePosition(stock.low, stock.high, stock.price) : null;
  const yearPosition = stock.low52 !== null && stock.high52 !== null ? rangePosition(stock.low52, stock.high52, stock.price) : null;

  const rows = [
    { key: 'open', value: format.price(stock.open) },
    { key: 'prevClose', value: format.price(stock.prevClose) },
  ];
  if (stock.kind === 'stock') {
    rows.push(
      { key: 'volume', value: format.big(stock.volume) },
      { key: 'avgVolume', value: format.big(stock.avgVolume) },
      { key: 'relVolume', value: stock.volume !== null && stock.avgVolume ? `${format.num(stock.volume / stock.avgVolume)}×` : DASH },
      { key: 'marketCap', value: stock.marketCap !== null ? money(format.big(stock.marketCap)) : DASH },
      { key: 'pe', value: format.num(stock.pe, 1) },
      { key: 'eps', value: stock.eps !== null ? money(format.num(stock.eps)) : DASH },
      { key: 'dividend', value: stock.dividend !== null ? `${money(format.num(stock.dividend))} · ${format.plainPct(stock.dividendYield)}` : DASH },
    );
  }

  return (
    <>
      <h2 className="ser pnl-title" style={{ marginBottom: 8 }}>{t('stock.stats')}</h2>
      {rows.map((row) => (
        <LeaderRow key={row.key} label={t(`stock.sk.${row.key}`)} numeric>{row.value}</LeaderRow>
      ))}
      {dayPosition !== null && <RangeBar label={t('stock.sk.dayRange')} low={stock.low!} high={stock.high!} position={dayPosition} />}
      {yearPosition !== null && (
        <RangeBar
          label={t('stock.w52')}
          low={stock.low52!}
          high={stock.high52!}
          position={yearPosition}
          note={
            <>
              <span className="num">{format.pct(Math.max(0, (stock.price / stock.low52! - 1) * 100), 1)}</span> {t('stock.w52l')}
              {' · '}
              <span className="num">{format.pct(Math.min(0, (stock.price / stock.high52! - 1) * 100), 1)}</span> {t('stock.w52n')}
            </>
          }
        />
      )}
    </>
  );
}
