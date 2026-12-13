import type { ReactNode } from 'react';
import { EXCHANGES, sessionState, zonedTime } from '../../shared/exchanges';
import type { ExchangeId, Freshness, History } from '../../shared/types';
import { useT } from '../i18n';
import { sparkPath } from '../lib/chart';
import { direction, useFormat } from '../lib/format';
import { useNow } from '../lib/useNow';

interface SegProps<T extends string> {
  label: string;
  options: { value: NoInfer<T>; label: string; disabled?: boolean }[];
  value: T;
  onChange(value: NoInfer<T>): void;
}

export function Seg<T extends string>({ label, options, value, onChange }: SegProps<T>) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          className={option.value === value ? 'on' : ''}
          aria-pressed={option.value === value}
          disabled={option.disabled}
          style={option.disabled ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Badge({ value, size = 12.5 }: { value: number | null; size?: number }) {
  const format = useFormat();
  return (
    <span className={`num bdg ${direction(value)}`} style={{ fontSize: size }}>
      {format.pct(value)}
    </span>
  );
}

interface SparklineProps {
  values: number[];
  change: number | null;
  width?: number | string;
  height?: number;
}

export function Sparkline({ values, change, width = '100%', height = 26 }: SparklineProps) {
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" width={width} height={height} aria-hidden="true">
      <path className={`sl ${direction(change)}`} d={sparkPath(values)} />
    </svg>
  );
}

interface FreshnessProps {
  freshness: Freshness;
  time: string;
  exchange?: ExchangeId;
}

export function FreshnessNote({ freshness, time, exchange }: FreshnessProps) {
  const { t } = useT();
  const format = useFormat();
  const now = useNow();
  const closed = exchange !== undefined && !sessionState(EXCHANGES[exchange], now).isOpen;
  return (
    <span style={{ fontSize: 12, color: 'var(--ink3)', whiteSpace: 'nowrap' }}>
      {t(closed ? 'common.atClose' : `common.${freshness}`)} · <span className="num">{format.stamp(time)}</span>
    </span>
  );
}

export function SessionNote({ history, exchange: exchangeId }: { history: History; exchange: ExchangeId }) {
  const { t } = useT();
  const format = useFormat();
  const { session } = history;
  if (!session || session.kind === 'today') return null;
  const exchange = EXCHANGES[exchangeId];
  const text = session.kind === 'previous'
    ? t('stock.sessionPrev', { date: format.weekdayDate(session.day) })
    : t('stock.sessionPre', { time: format.time(zonedTime(session.day, exchange.open, exchange.timezone)) });
  return <p style={{ margin: '0 0 8px', fontSize: 12, fontWeight: 500, color: 'var(--brass)' }}>{text}</p>;
}

export function Loading({ height = 120 }: { height?: number }) {
  const { t } = useT();
  return (
    <div className="note" role="status" style={{ minHeight: height }}>
      <span className="skel" style={{ width: 140, height: 6 }} />
      <p style={{ fontSize: 12.5, color: 'var(--ink3)' }}>{t('common.loading')}</p>
    </div>
  );
}

export function Notice({ children, height = 120 }: { children: ReactNode; height?: number }) {
  return (
    <div className="note" style={{ minHeight: height }}>
      <p className="ser note-text">{children}</p>
    </div>
  );
}

export function ErrorNotice({ height = 120 }: { height?: number }) {
  const { t } = useT();
  return (
    <div className="note" role="alert" style={{ minHeight: height }}>
      <p className="ser note-text">{t('common.error')}</p>
      <button className="btn" onClick={() => window.location.reload()}>{t('common.retry')}</button>
    </div>
  );
}

export function PanelTitle({ children, small = false }: { children: ReactNode; small?: boolean }) {
  return <h2 className={`ser pnl-title${small ? ' sm' : ''}`}>{children}</h2>;
}
