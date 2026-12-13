import { EXCHANGES, sessionState } from '../../../shared/exchanges';
import type { StockSummary } from '../../../shared/types';
import { useT } from '../../i18n';
import { direction, useFormat } from '../../lib/format';
import { useNow } from '../../lib/useNow';
import { LivePill } from '../LivePill';
import { FreshnessNote } from '../ui';

export function QuoteLive({ summary }: { summary: StockSummary }) {
  const { t } = useT();
  const format = useFormat();
  const now = useNow();
  if (summary.freshness === 'eod' || !sessionState(EXCHANGES[summary.exchange], now).isOpen) {
    return <FreshnessNote freshness={summary.freshness} time={summary.time} exchange={summary.exchange} />;
  }
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--ink3)' }}>
      <LivePill live>{t(summary.freshness === 'delayed' ? 'stock.liveDelayed' : 'stock.live')}</LivePill>
      <span className="num">{format.stamp(summary.time)}</span>
    </span>
  );
}

export function ExtendedLine({ summary }: { summary: StockSummary }) {
  const { t } = useT();
  const format = useFormat();
  const ext = summary.extended;
  if (!ext) return null;
  return (
    <p style={{ flexBasis: '100%', margin: 0, fontSize: 13, color: 'var(--ink2)' }}>
      {t(ext.session === 'pre' ? 'stock.extPre' : 'stock.extPost')}{' '}
      <span className="num" style={{ color: 'var(--ink)', fontWeight: 500 }}>{format.price(ext.price)}</span>{' '}
      <span className={`num ${direction(ext.change)}`}>{format.signed(ext.change)} ({format.pct(ext.changePct)})</span>
      <span style={{ color: 'var(--ink3)' }}> · <span className="num">{format.stamp(ext.time)}</span></span>
    </p>
  );
}
