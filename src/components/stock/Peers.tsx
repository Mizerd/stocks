import { Link } from 'react-router-dom';
import { shortSymbol } from '../../../shared/catalog';
import { EXCHANGES } from '../../../shared/exchanges';
import type { Listing } from '../../../shared/types';
import { useT } from '../../i18n';
import { useSummaries, withHistory } from '../../lib/api';
import { useFormat } from '../../lib/format';
import type { Peer, PeerReason } from '../../lib/market';
import { prefetchProps } from '../../lib/prefetch';
import { Badge, PanelTitle, Sparkline } from '../ui';

const REASON_KEY: Record<PeerReason, string> = { sectorExchange: 'stock.whySecEx', sectorRegion: 'stock.whySecReg', exchange: 'stock.whyEx' };

interface Props {
  instrument: Listing;
  peers: Peer[];
  compareTo: string;
}

export function Peers({ instrument, peers, compareTo }: Props) {
  const { t } = useT();
  const format = useFormat();
  const histories = useSummaries(peers.map((peer) => peer.stock.symbol));
  const stocks = peers.map((peer) => withHistory(peer.stock, histories.get(peer.stock.symbol)));
  const describeMatch = (reason: PeerReason) => t(REASON_KEY[reason], {
    place: reason === 'sectorRegion' ? t(`common.bloc.${instrument.region.toLowerCase()}`) : EXCHANGES[instrument.exchange].short,
  });

  return (
    <section className="pnl">
      <div className="pnl-head">
        <PanelTitle>{t('stock.peers')}</PanelTitle>
        <Link to={compareTo} className="link">{t('stock.peersCmp')}</Link>
      </div>
      {stocks.length > 0 && (
        <div className="scroll-x" style={{ marginTop: 10 }}>
          <div className="qt wide">
            <div className="lbl tbl-head qt-peers">
              <span>{t('stock.cSym')}</span>
              <span>{t('stock.cName')}</span>
              <span>{t('stock.cDay')}</span>
              <span className="r">{t('stock.cPrice')}</span>
              <span className="r">{t('stock.cChg')}</span>
              <span className="r">{t('stock.cPe')}</span>
              <span className="r">{t('stock.cCap')}</span>
            </div>
            {stocks.map((stock, i) => (
              <Link key={stock.symbol} to={`/stock/${stock.symbol}`} className="row tbl-row qt-peers" {...prefetchProps(stock.symbol)}>
                <span className="num c-sym" style={{ fontWeight: 600 }}>{shortSymbol(stock.symbol)}</span>
                <span className="c-name" style={{ minWidth: 0 }}>
                  <span className="clip" style={{ display: 'block' }}>{stock.name}</span>
                  <span style={{ display: 'block', fontSize: 11.5, lineHeight: 1.3, color: 'var(--ink3)' }}>{describeMatch(peers[i].reason)}</span>
                </span>
                <span className="c-spark"><Sparkline values={stock.spark} change={stock.changePct} /></span>
                <span className="num r c-price">
                  {format.price(stock.price)} <span className="cur">{stock.currency}</span>
                </span>
                <span className="r c-chg"><Badge value={stock.changePct} /></span>
                <span className="num r c-pe" style={{ fontSize: 12.5 }}>{format.num(stock.pe, 1)}</span>
                <span className="num r c-cap" style={{ fontSize: 12.5, color: 'var(--ink2)' }}>{format.big(stock.marketCap)}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
