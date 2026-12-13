// Foreign companies listed on a Nordic exchange (AZN, ABB) carry the whole company's share count,
// so their tile shows the whole company valued at that line's price.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { runnerImport } from 'vite';

const OUT = 'public/data/heatmap.json';
const IDS = 'scripts/heatmap/ids.json';

const load = async (path) => (await runnerImport(path)).module;
const [universe, nasdaq, nordic, euronext, baltic, catalog, icb, exchanges, { brand }] = await Promise.all([
  load('./worker/universe.ts'), load('./worker/providers/nasdaq.ts'), load('./worker/providers/nordic.ts'),
  load('./worker/providers/euronext.ts'), load('./worker/providers/baltic.ts'), load('./shared/catalog.ts'),
  load('./shared/icb.ts'), load('./shared/exchanges.ts'), load('./src/config/brand.ts'),
]);
const labels = JSON.parse(await readFile('src/i18n/en/heatmap.json', 'utf8')).icb;
const { tickerSymbol, toSector } = universe;
const { SECTOR_ICB, BALTIC_SUPERSECTOR_ICB, usIndustryKey } = icb;

const USER_AGENT = `stocks-viewer/1.0 (+${brand.siteUrl.replace(/^https?:\/\//, '')})`;
const today = new Date().toISOString().slice(0, 10);

async function fetchWithRetry(url, accept = 'application/json') {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: accept }, signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`${new URL(url).hostname} answered ${response.status}`);
      return await response.text();
    } catch (error) {
      if (attempt > 0) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

async function loadInBatches(items, work) {
  const results = new Array(items.length).fill(null);
  let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < items.length) {
      const index = next++;
      try {
        results[index] = await work(items[index]);
      } catch (error) {
        console.warn(`  ${error.message}`);
      }
    }
  }));
  return results;
}

function industryKey(code, sector) {
  if (code && labels[code]) return code;
  return sector ? SECTOR_ICB[sector] : undefined;
}

const findCatalogueStock = (provider, id) => catalog.STOCKS.find((stock) => stock.provider === provider && stock.providerId === id);

async function loadUsData() {
  const lists = await Promise.all(['nasdaq', 'nyse'].map(async (market) => {
    const url = `https://api.nasdaq.com/api/screener/stocks?tableonly=true&download=true&limit=5000&marketcap=mega|large&exchange=${market}`;
    return nasdaq.parseUsScreener(JSON.parse(await fetchWithRetry(url))).map((row) => ({ row, exchange: market === 'nasdaq' ? 'XNAS' : 'XNYS' }));
  }));
  const stocks = {};
  const ids = {};
  const byCompany = new Map();
  for (const { row, exchange } of lists.flat()) {
    const symbol = findCatalogueStock('nasdaq', row.ticker.replace('/', '.'))?.symbol ?? tickerSymbol(row.ticker, '');
    const industry = usIndustryKey(row.industry, symbol, toSector(row.sector, row.industry, row.ticker));
    if (!industry) continue;
    stocks[symbol] = { industry };
    ids[symbol] = { ticker: row.ticker.replace('/', '.'), exchange };
    byCompany.set(row.name, [...(byCompany.get(row.name) ?? []), { symbol, volume: row.volume ?? 0 }]);
  }
  // Nasdaq gives each share class the whole company's market value: only the most traded class is sized.
  for (const lines of byCompany.values()) {
    lines.sort((a, b) => b.volume - a.volume);
    for (const { symbol } of lines.slice(1)) stocks[symbol].secondary = true;
  }
  return { stocks, ids };
}

const NORDIC = { HEL: { suffix: '.HE', exchange: 'XHEL', country: 'FI' }, CPH: { suffix: '.CO', exchange: 'XCSE', country: 'DK' }, STO: { suffix: '.ST', exchange: 'XSTO', country: 'SE' } };

async function loadNordicData() {
  const rows = (await Promise.all(Object.keys(NORDIC).map(async (market) => {
    const json = JSON.parse(await fetchWithRetry(`https://api.nasdaq.com/api/nordic/screener/shares?category=MAIN_MARKET&tableonly=true&market=${market}`));
    return nordic.parseNordicScreener(json).map((row) => ({ row, market }));
  }))).flat();
  const summaries = await loadInBatches(rows, async ({ row }) =>
    nordic.parseNordicSummaryMeta(JSON.parse(await fetchWithRetry(`https://api.nasdaq.com/api/nordic/instruments/${row.orderbookId}/summary?assetClass=SHARES&lang=en`))));
  const stocks = {};
  const ids = {};
  const byIsin = new Map();
  rows.forEach(({ row, market }, i) => {
    const meta = summaries[i];
    const { suffix, exchange, country } = NORDIC[market];
    const symbol = findCatalogueStock('nordic', row.orderbookId)?.symbol ?? tickerSymbol(row.ticker, suffix);
    const industry = industryKey(meta?.icb, toSector(row.sector));
    if (!industry) return;
    stocks[symbol] = { industry, ...(meta?.shares ? { shares: meta.shares } : {}) };
    ids[symbol] = { isin: row.isin, ticker: row.ticker, exchange };
    const home = row.isin.startsWith(country);
    byIsin.set(row.isin, [...(byIsin.get(row.isin) ?? []), { symbol, home, turnover: (row.volume ?? 0) * (row.price ?? 0) }]);
  });
  // A company listed on several Nordic exchanges is shown once: on its home market, or else where it trades most.
  for (const lines of byIsin.values()) {
    lines.sort((a, b) => Number(b.home) - Number(a.home) || b.turnover - a.turnover);
    for (const { symbol } of lines.slice(1)) stocks[symbol].secondary = true;
  }
  return { stocks, ids, counted: summaries.filter(Boolean).length };
}

async function loadEuronextData() {
  const lines = catalog.STOCKS.filter((stock) => stock.provider === 'euronext');
  const base = 'https://live.euronext.com/en/ajax/getFactsheetInfoBlock/STOCK';
  const facts = await loadInBatches(lines, async (instrument) => {
    const [trading, icbBlock] = await Promise.all([
      fetchWithRetry(`${base}/${instrument.providerId}/fs_tradinginfo_block`, 'text/html'),
      fetchWithRetry(`${base}/${instrument.providerId}/fs_icb_block`, 'text/html'),
    ]);
    return { shares: euronext.parseAdmittedShares(trading), icb: euronext.parseIcbSupersector(icbBlock) };
  });
  const stocks = {};
  const ids = {};
  lines.forEach((instrument, i) => {
    stocks[instrument.symbol] = { industry: industryKey(facts[i]?.icb, instrument.sector), ...(facts[i]?.shares ? { shares: facts[i].shares } : {}) };
    ids[instrument.symbol] = { isin: instrument.providerId.split('-')[0], ticker: instrument.symbol.split('.')[0], exchange: instrument.exchange };
  });
  return { stocks, ids, counted: facts.filter((fact) => fact?.shares).length };
}

const BALTIC = { VLN: { suffix: '.VS', exchange: 'XLIT' }, RIG: { suffix: '.RG', exchange: 'XRIS' }, TLN: { suffix: '.TL', exchange: 'XTAL' } };

async function loadBalticData() {
  // The latest session that has closed, so the price and the market value are from the same moment.
  const vilnius = exchanges.EXCHANGES.XLIT;
  const now = new Date();
  let session = exchanges.latestSession(vilnius, now);
  if (session.closes > now) session = exchanges.latestSession(vilnius, new Date(session.opens.getTime() - 60000));
  const day = exchanges.zonedParts(session.opens, 'Europe/Vilnius').day;
  const base = 'https://nasdaqbaltic.com/statistics/en';
  const [list, caps] = await Promise.all([
    fetchWithRetry(`${base}/shares?date=${day}`, 'text/html').then(baltic.parseBalticShareList),
    fetchWithRetry(`${base}/capitalization?filter=1&start=${day}&end=${day}`, 'text/html').then(baltic.parseBalticCapitalization),
  ]);
  const stocks = {};
  const ids = {};
  for (const row of Object.values(list.rows)) {
    const home = BALTIC[row.home];
    if (!home) continue;
    const symbol = findCatalogueStock('baltic', row.isin)?.symbol ?? tickerSymbol(row.ticker, home.suffix);
    const industry = industryKey(BALTIC_SUPERSECTOR_ICB[row.supersector.trim()], toSector(row.industry));
    if (!industry) continue;
    const shares = caps[row.isin] && row.last ? Math.round(caps[row.isin] / row.last) : null;
    stocks[symbol] = { industry, ...(shares ? { shares } : {}) };
    ids[symbol] = { isin: row.isin, ticker: row.ticker, exchange: home.exchange };
  }
  return { stocks, ids, day };
}

const SOURCES = {
  us: { run: loadUsData, owns: (symbol) => !symbol.includes('.') },
  nordic: { run: loadNordicData, owns: (symbol) => /\.(HE|CO|ST)$/.test(symbol) },
  euronext: { run: loadEuronextData, owns: (symbol) => catalog.STOCKS.some((stock) => stock.symbol === symbol && stock.provider === 'euronext') },
  baltic: { run: loadBalticData, owns: (symbol) => /\.(VS|RG|TL)$/.test(symbol) },
};

const previous = await readFile(OUT, 'utf8').then(JSON.parse, () => null);
const oldIds = await readFile(IDS, 'utf8').then(JSON.parse, () => ({}));
const stocks = {};
const ids = {};
const sharesAsOf = { ...previous?.sharesAsOf };
let sourcesLoaded = 0;

for (const [name, source] of Object.entries(SOURCES)) {
  const started = Date.now();
  const before = Object.keys(previous?.stocks ?? {}).filter(source.owns);
  const keepPreviousData = () => before.forEach((symbol) => {
    stocks[symbol] = previous.stocks[symbol];
    if (oldIds[symbol]) ids[symbol] = oldIds[symbol];
  });
  let result;
  try {
    result = await source.run();
  } catch (error) {
    console.warn(`${name}: failed (${error.message}); keeping ${before.length} earlier entries`);
    keepPreviousData();
    continue;
  }
  const found = Object.keys(result.stocks).length;
  if (found < 0.9 * before.length) {
    console.warn(`${name}: only ${found} entries against ${before.length} before; keeping the earlier ones`);
    keepPreviousData();
    continue;
  }
  sourcesLoaded++;
  for (const [symbol, entry] of Object.entries(result.stocks)) {
    const { logo, logoRatio, logoMode } = previous?.stocks[symbol] ?? {};
    stocks[symbol] = logo ? { ...entry, logo, ...(logoRatio ? { logoRatio } : {}), ...(logoMode ? { logoMode } : {}) } : entry;
  }
  Object.assign(ids, result.ids);
  if (name !== 'us') sharesAsOf[name] = result.day ?? today;
  const sized = Object.values(result.stocks).filter((stock) => stock.shares).length;
  const secondary = Object.values(result.stocks).filter((stock) => stock.secondary).length;
  console.log(`${name}: ${found} stocks, ${sized} with shares, ${secondary} secondary${result.counted !== undefined ? `, ${result.counted} detail pages read` : ''} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
}

if (sourcesLoaded === 0) {
  console.error('No source could be read; nothing written.');
  process.exit(1);
}

const lines = (record) => Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${JSON.stringify(record[key])}`).join(',\n');
const sorted = (record) => Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
await mkdir('public/data', { recursive: true });
await mkdir('scripts/heatmap', { recursive: true });
await writeFile(OUT, `{"built":"${today}","sharesAsOf":${JSON.stringify(sorted(sharesAsOf))},"stocks":{\n${lines(stocks)}\n}}\n`);
await writeFile(IDS, `{\n${lines(ids)}\n}\n`);
console.log(`Wrote ${OUT}: ${Object.keys(stocks).length} stocks.`);
