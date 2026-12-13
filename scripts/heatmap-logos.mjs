// Run after heatmap:data creates ids.json. Review the contact sheet before committing logos.
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runnerImport } from 'vite';

const META = 'public/data/heatmap.json';
const IDS = 'scripts/heatmap/ids.json';
const DENYLIST = 'scripts/heatmap/logo-denylist.json';
const MODES = 'scripts/heatmap/logo-modes.json';
const LOGOS = 'public/logos';
const SHEET = process.argv[2] ?? join(tmpdir(), 'logo-sheet.html');
const CACHE = join(tmpdir(), 'heatmap-logos-commons.json');
const { brand } = (await runnerImport('./src/config/brand.ts')).module;
const USER_AGENT = `stocks-viewer/1.0 (+${brand.siteUrl.replace(/^https?:\/\//, '')}; logos, paced)`;
const MAX_BYTES = 48 * 1024;
const TODAY = new Date().toISOString().slice(0, 10);

// Copyright tags accepted, each meaning nobody holds a copyright in the file: too simple to be protected
// (PD-textlogo, PD-simple, PD-ineligible, and PD-shape for plain geometric marks) or released by its author (CC0).
// PD-self alone is not accepted: on a company's logo it is an uploader's claim to be the author, which Commons cannot
// check. Trademark notices are fine next to one of these: the site names companies only to identify them.
// Tags that limit the public-domain status to the United States refuse a file even next to an accepted one.
const US_ONLY = ['PD-ineligible-USonly', 'PD-USonly', 'PD-textlogo-USonly'];
const TAGS = { 'PD-textlogo': 'PD-textlogo', 'PD-text': 'PD-textlogo', 'PD-simple': 'PD-simple', 'PD-ineligible': 'PD-ineligible', 'PD-shape': 'PD-shape', 'Cc-zero': 'CC0', 'CC-zero': 'CC0', CC0: 'CC0' };

const meta = JSON.parse(await readFile(META, 'utf8'));
const ids = JSON.parse(await readFile(IDS, 'utf8'));
const deny = JSON.parse(await readFile(DENYLIST, 'utf8'));
const deniedFiles = new Set(Object.keys(deny.files ?? {}));
const deniedStocks = new Set(Object.keys(deny.stocks ?? {}));
// Stocks whose item goes by a name unrelated to the stock's, checked by hand to be the same company.
const confirmed = new Set(Object.keys(deny.confirmed ?? {}));
const modeOverrides = existsSync(MODES) ? JSON.parse(await readFile(MODES, 'utf8')) : {};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const chunks = (items, size) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
const quoted = (values) => values.map((value) => JSON.stringify(value)).join(' ');
const itemId = (uri) => uri.replace(/^.*\//, '');
const fileName = (url) => decodeURIComponent(url.replace(/^.*Special:FilePath\//, '')).replaceAll('_', ' ');

async function requestWithBackoff(service, request) {
  for (let attempt = 0, wait = 30000; ; attempt++, wait = Math.min(wait * 2, 600000)) {
    let response;
    try {
      response = await request();
    } catch (error) {
      if (attempt >= 4) throw error;
      console.warn(`  ${service}: ${error.message}; waiting ${wait / 1000} s`);
      await sleep(wait);
      continue;
    }
    if (response.ok) return response;
    if ((response.status !== 429 && response.status < 500) || attempt >= 8) throw new Error(`${service} answered ${response.status}`);
    const asked = Number(response.headers.get('retry-after')) * 1000;
    const pause = Math.max(wait, Number.isFinite(asked) ? asked + 1000 : 0);
    console.warn(`  ${service} answered ${response.status}; waiting ${Math.round(pause / 1000)} s`);
    await sleep(pause);
  }
}

const started = Date.now();
const step = (text) => console.log(`[${Math.round((Date.now() - started) / 1000)} s] ${text}`);
async function sparql(query) {
  const response = await requestWithBackoff('Wikidata', () => fetch('https://query.wikidata.org/sparql', {
    method: 'POST',
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ query }),
    signal: AbortSignal.timeout(90000),
  }));
  await sleep(1000);
  return (await response.json()).results.bindings;
}

async function sparqlAll(values, size, query) {
  const rows = [];
  for (const part of chunks(values, size)) rows.push(...(await sparql(query(part))));
  return rows;
}
const itemValues = (items) => items.map((entityId) => `wd:${entityId}`).join(' ');

const GENERIC = new Set(['inc', 'incorporated', 'corp', 'corporation', 'co', 'company', 'companies', 'the', 'group', 'grupe', 'grupa', 'holding', 'holdings',
  'plc', 'ltd', 'limited', 'ab', 'publ', 'oyj', 'abp', 'oy', 'asa', 'as', 'a/s', 'sa', 's.a', 'nv', 'n.v', 'se', 'ag', 'spa', 's.p.a', 'llc', 'lp', 'l.p',
  'class', 'a', 'b', 'c', 'ordinary', 'shares', 'common', 'stock', 'adr', 'ads', 'akcine', 'bendrove', 'ab.', 'grupp', 'aktiebolag', 'oyj.', '&', 'and', 'de']);
const allWords = (name) => (name ?? '').toLowerCase().replace(/[øœæßł]/g, (c) => ({ ø: 'o', œ: 'oe', æ: 'ae', ß: 'ss', ł: 'l' })[c])
  .normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/[,()/-]/g, ' ').split(/\s+/).map((word) => word.replace(/[^a-z0-9]/g, '')).filter(Boolean);
const distinctiveWords = (name) => allWords(name).filter((word) => !GENERIC.has(word));

function sameCompanyName(left, right) {
  const name = distinctiveWords(left).join(' ');
  return name !== '' && name === distinctiveWords(right).join(' ');
}

function matchesInitials(words, name) {
  const initials = words.filter((word) => !['of', 'and', 'the', 'de'].includes(word)).map((word) => word[0]).join('');
  return initials.length >= 3 && name.startsWith(initials);
}

function areNamesRelated(left, right) {
  const leftWords = distinctiveWords(left);
  const rightWords = distinctiveWords(right);
  if (!leftWords.length || !rightWords.length) return false;
  if (leftWords.some((word) => rightWords.includes(word))) return true;

  const leftJoined = leftWords.join('');
  const rightJoined = rightWords.join('');
  if (leftWords.some((word) => word.length >= 4 && rightJoined.includes(word))) return true;
  if (rightWords.some((word) => word.length >= 4 && leftJoined.includes(word))) return true;

  return matchesInitials(allWords(left), rightWords[0]) || matchesInitials(leftWords, rightWords[0])
    || matchesInitials(allWords(right), leftWords[0]) || matchesInitials(rightWords, leftWords[0]);
}

const COUNTRY_WORDS = new Set(['lietuva', 'lithuania', 'latvija', 'latvia', 'eesti', 'estonia', 'suomi', 'finland', 'sverige', 'sweden', 'norge', 'norway',
  'danmark', 'denmark', 'polska', 'poland', 'deutschland', 'germany', 'france', 'italia', 'italy', 'espana', 'spain', 'nederland', 'belgium', 'belgique',
  'osterreich', 'austria', 'schweiz', 'suisse', 'brasil', 'brazil', 'mexico', 'india', 'japan', 'china', 'uk', 'usa', 'baltic', 'baltics', 'nordic']);
function usesParentBrand(parent, stock) {
  const parentWords = distinctiveWords(parent);
  const stockWords = distinctiveWords(stock);
  if (!parentWords.length || stockWords.length <= parentWords.length) return false;
  if (!parentWords.every((word, index) => stockWords[index] === word)) return false;
  return stockWords.slice(parentWords.length).every((word) => COUNTRY_WORDS.has(word));
}

// Wikidata items under which each exchange's listings are recorded (P414), as found on 14 Nov 2026: the exchange
// itself and the group or older names that listings still use.
const EXCHANGE_ITEMS = {
  XNAS: ['Q82059'], XNYS: ['Q13677'], XCSE: ['Q1019983', 'Q1132158'], XSTO: ['Q1019992', 'Q1132158'], XHEL: ['Q581755', 'Q1132158'],
  XTAL: ['Q1433248'], XRIS: ['Q1624698'], XLIT: ['Q600958'], XPAR: ['Q2385849', 'Q842108'], XAMS: ['Q478720', 'Q842108'],
  XMIL: ['Q936563', 'Q3642744', 'Q842108'],
};
const COUNTRY = { XNAS: ['Q30', 'en'], XNYS: ['Q30', 'en'], XCSE: ['Q35', 'da'], XSTO: ['Q34', 'sv'], XHEL: ['Q33', 'fi'], XTAL: ['Q191', 'et'],
  XRIS: ['Q211', 'lv'], XLIT: ['Q37', 'lt'], XPAR: ['Q142', 'fr'], XAMS: ['Q55', 'nl'], XMIL: ['Q38', 'it'] };

const universe = (await runnerImport('./worker/universe.ts')).module;
const listed = new Map();
for (const market of ['us', 'nordic', 'euronext', 'baltic']) {
  const { items, failed } = await universe.marketData(market);
  if (failed.length) console.warn(`  ${market}: ${failed.join(', ')} could not be read; their stocks are matched without names`);
  for (const { inst } of items) listed.set(inst.symbol, inst);
}

const symbols = Object.keys(meta.stocks).filter((symbol) => ids[symbol] && !deniedStocks.has(symbol));
const nameOf = (symbol) => listed.get(symbol)?.name ?? '';
const matches = new Map(symbols.map((symbol) => [symbol, []]));
const addMatch = (symbol, item, how) => {
  const list = matches.get(symbol);
  if (!list.some((match) => match.item === item)) list.push({ item, how });
};

step('matching by ISIN');
const byIsin = new Map();
for (const row of await sparqlAll([...new Set(symbols.map((symbol) => ids[symbol].isin).filter(Boolean))], 400,
  (part) => `SELECT ?isin ?item WHERE { VALUES ?isin { ${quoted(part)} } ?item wdt:P946 ?isin }`)) {
  byIsin.set(row.isin.value, [...(byIsin.get(row.isin.value) ?? []), itemId(row.item.value)]);
}
step('matching by ticker');
const byTicker = new Map();
const exchangeValues = [...new Set(Object.values(EXCHANGE_ITEMS).flat())].map((entityId) => `wd:${entityId}`).join(' ');
for (const row of await sparqlAll([...new Set(symbols.map((symbol) => ids[symbol].ticker))], 400,
  (part) => `SELECT ?ticker ?ex ?item WHERE { VALUES ?ticker { ${quoted(part)} } ?item p:P414 ?st . ?st ps:P414 ?ex ; pq:P249 ?ticker .
    VALUES ?ex { ${exchangeValues} } ?st wikibase:rank ?rank FILTER(?rank != wikibase:DeprecatedRank) FILTER NOT EXISTS { ?st pq:P582 ?end } }`)) {
  const key = `${itemId(row.ex.value)}|${row.ticker.value}`;
  byTicker.set(key, [...(byTicker.get(key) ?? []), itemId(row.item.value)]);
}
step('matching by Wikipedia article');
const byWiki = new Map();
for (const row of await sparqlAll([...new Set(symbols.map((symbol) => listed.get(symbol)?.wiki).filter(Boolean))], 200,
  (part) => `SELECT ?title ?item WHERE { VALUES ?title { ${part.map((t) => `${JSON.stringify(t)}@en`).join(' ')} }
    ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?title }`)) {
  byWiki.set(row.title.value, itemId(row.item.value));
}
for (const symbol of symbols) {
  const { isin, ticker, exchange } = ids[symbol];
  for (const item of (isin && byIsin.get(isin)) ?? []) addMatch(symbol, item, 'isin');
  for (const ex of EXCHANGE_ITEMS[exchange] ?? []) for (const item of byTicker.get(`${ex}|${ticker}`) ?? []) addMatch(symbol, item, 'ticker');
  const wiki = listed.get(symbol)?.wiki;
  if (wiki && byWiki.has(wiki)) addMatch(symbol, byWiki.get(wiki), 'wiki');
}

step('matching by name');
// 1d. By name, for stocks still without an item: the search's hits whose label or alias is the same name and that
// are listed on the stock's exchange, carry its ticker, or are businesses of the exchange's country. One hit only.
const unmatched = symbols.filter((symbol) => matches.get(symbol).length === 0 && nameOf(symbol));
const searches = unmatched.flatMap((symbol) => {
  const language = COUNTRY[ids[symbol].exchange]?.[1] ?? 'en';
  const languages = new Set(['en', language]);
  return [...languages].map((lang) => ({ lang, name: nameOf(symbol) }));
});
const hits = new Map();
// Small batches: the search service answers a long list of searches only in part.
for (const part of chunks(searches, 15)) {
  const rows = await sparql(`SELECT ?name ?lang ?item ?label WHERE {
    VALUES (?name ?lang) { ${part.map(({ name, lang }) => `(${JSON.stringify(name)} ${JSON.stringify(lang)})`).join(' ')} }
    SERVICE wikibase:mwapi { bd:serviceParam wikibase:endpoint "www.wikidata.org"; wikibase:api "EntitySearch"; mwapi:search ?name; mwapi:language ?lang; mwapi:limit "7" .
      ?item wikibase:apiOutputItem mwapi:item . }
    { ?item rdfs:label ?label } UNION { ?item skos:altLabel ?label } }`);
  for (const row of rows) {
    if (!sameCompanyName(row.name.value, row.label.value)) continue;
    const key = row.name.value;
    hits.set(key, new Set([...(hits.get(key) ?? []), itemId(row.item.value)]));
  }
}
const hitItems = [...new Set([...hits.values()].flatMap((set) => [...set]))];
const facts = new Map(hitItems.map((entityId) => [entityId, { exchanges: new Set(), tickers: new Set(), countries: new Set(), business: false }]));
// Tickers are kept with their exchange: "RTX" on the NYSE is not RTX A/S in Copenhagen.
for (const row of await sparqlAll(hitItems, 300, (part) => `SELECT ?item ?ex ?ticker WHERE { VALUES ?item { ${itemValues(part)} } ?item p:P414 ?st . ?st ps:P414 ?ex . OPTIONAL { ?st pq:P249 ?ticker } }`)) {
  facts.get(itemId(row.item.value)).exchanges.add(itemId(row.ex.value));
  if (row.ticker) facts.get(itemId(row.item.value)).tickers.add(`${itemId(row.ex.value)}|${row.ticker.value}`);
}
for (const row of await sparqlAll(hitItems, 300, (part) => `SELECT ?item ?country ?business WHERE { VALUES ?item { ${itemValues(part)} }
    OPTIONAL { ?item wdt:P17 ?country } BIND(EXISTS { ?item wdt:P31/wdt:P279? ?t VALUES ?t { wd:Q4830453 wd:Q6881511 wd:Q783794 wd:Q891723 wd:Q2401749 wd:Q1589009 } } AS ?business) }`)) {
  const itemFacts = facts.get(itemId(row.item.value));
  if (row.country) itemFacts.countries.add(itemId(row.country.value));
  if (row.business.value === 'true') itemFacts.business = true;
}
for (const symbol of unmatched) {
  const { ticker, exchange } = ids[symbol];
  const found = [...(hits.get(nameOf(symbol)) ?? [])].filter((entityId) => {
    const itemFacts = facts.get(entityId);
    // The same ticker on another exchange counts only for names long enough not to be shared ("RTX" is two companies).
    const sameTicker = [...itemFacts.tickers].some((t) => t.endsWith(`|${ticker}`)) && distinctiveWords(nameOf(symbol)).join('').length >= 4;
    return (EXCHANGE_ITEMS[exchange] ?? []).some((ex) => itemFacts.exchanges.has(ex)) || sameTicker || (itemFacts.business && itemFacts.countries.has(COUNTRY[exchange]?.[0]));
  });
  if (found.length === 1) addMatch(symbol, found[0], 'name');
}

const items = new Map();
async function loadItemDetails(qids) {
  const fresh = [...new Set(qids)].filter((entityId) => !items.has(entityId));
  for (const entityId of fresh) items.set(entityId, { label: '', dissolved: null, replacedBy: [], replaces: [], parents: [], brands: [], logos: [] });
  const loadProperty = async (prop, apply) => {
    for (const row of await sparqlAll(fresh, 300, (part) => `SELECT ?item ?v WHERE { VALUES ?item { ${itemValues(part)} } ?item wdt:${prop} ?v }`)) {
      apply(items.get(itemId(row.item.value)), row.v.value);
    }
  };
  await loadProperty('P576', (item, value) => (item.dissolved = !item.dissolved || value < item.dissolved ? value.slice(0, 10) : item.dissolved));
  await loadProperty('P1366', (item, value) => item.replacedBy.push(itemId(value)));
  await loadProperty('P1365', (item, value) => item.replaces.push(itemId(value)));
  await loadProperty('P749', (item, value) => item.parents.push(itemId(value)));
  await loadProperty('P127', (item, value) => item.parents.push(itemId(value)));
  await loadProperty('P1716', (item, value) => item.brands.push(itemId(value)));
  for (const row of await sparqlAll(fresh, 300, (part) => `SELECT ?item ?label WHERE { VALUES ?item { ${itemValues(part)} }
      OPTIONAL { ?item rdfs:label ?en FILTER(lang(?en) = "en") } OPTIONAL { ?item rdfs:label ?mul FILTER(lang(?mul) = "mul") }
      OPTIONAL { ?item rdfs:label ?any } BIND(COALESCE(?en, ?mul, ?any) AS ?label) }`)) {
    const item = items.get(itemId(row.item.value));
    if (!item.label && row.label) item.label = row.label.value;
  }
  for (const row of await sparqlAll(fresh, 200, (part) => `SELECT ?item ?logo ?rank ?start ?end WHERE { VALUES ?item { ${itemValues(part)} }
      ?item p:P154 ?st . ?st ps:P154 ?logo ; wikibase:rank ?rank . OPTIONAL { ?st pq:P580 ?start } OPTIONAL { ?st pq:P582 ?end } }`)) {
    items.get(itemId(row.item.value)).logos.push({
      file: fileName(row.logo.value), rank: row.rank.value.replace(/^.*#/, ''), start: row.start?.value.slice(0, 10) ?? null, end: row.end?.value.slice(0, 10) ?? null,
    });
  }
}
step('reading the items');
await loadItemDetails([...matches.values()].flatMap((list) => list.map((match) => match.item)));
await loadItemDetails([...items.values()].flatMap((item) => [...item.parents, ...item.brands, ...item.replacedBy]));

const datedPast = (file) => [...file.matchAll(/\b(?:(?:1[89]\d\d|20\d\d)\s*[-–—]|until|bis)\s*(1[89]\d\d|20\d\d)\b/gi)].some((match) => Number(match[1]) < Number(TODAY.slice(0, 4)))
  || /\b(old|former|historic(al)?|vintage|retro|previous|obsolete)\b/i.test(file);

function currentLogos(item) {
  let list = items.get(item).logos.filter((logo) => logo.rank !== 'DeprecatedRank' && !(logo.end && logo.end <= TODAY) && !datedPast(logo.file));
  if (list.some((logo) => logo.rank === 'PreferredRank')) list = list.filter((logo) => logo.rank === 'PreferredRank');
  const latest = list.reduce((max, logo) => (logo.start && logo.start > max ? logo.start : max), '');
  if (latest) list = list.filter((logo) => logo.start === latest);
  return [...new Set(list.map((logo) => logo.file))].sort((a, b) => Number(/\.svg$/i.test(b)) - Number(/\.svg$/i.test(a)));
}

const isDissolved = (entityId) => {
  const item = items.get(entityId);
  return Boolean(item.dissolved && item.dissolved <= TODAY);
};

const candidates = new Map();
for (const symbol of symbols) {
  const name = nameOf(symbol);
  let list = matches.get(symbol);
  // An item that another match replaces, or that names another match as its successor, is the former company.
  const matched = new Set(list.map((match) => match.item));
  const replaced = new Set([...list.flatMap((match) => items.get(match.item).replaces),
    ...list.filter((match) => items.get(match.item).replacedBy.some((entityId) => matched.has(entityId))).map((match) => match.item)]);
  list = list.filter((match) => !isDissolved(match.item) && !replaced.has(match.item));
  // Two live items for one stock (a company and its subsidiary sharing an ISIN): the one named like the stock.
  if (name && list.length > 1) {
    const exactMatches = list.filter((match) => sameCompanyName(items.get(match.item).label, name));
    if (exactMatches.length) list = exactMatches;
  }
  if (name && !confirmed.has(symbol)) list = list.filter((match) => match.how === 'name' || areNamesRelated(items.get(match.item).label, name));
  const options = [];
  for (const { item, how } of list) {
    for (const file of currentLogos(item)) options.push({ file, item, how });
  }
  // The parent's or the brand's logo, only under the same name as the stock.
  for (const match of list) {
    const item = items.get(match.item);
    for (const other of [...item.brands, ...item.parents]) {
      if (!items.has(other) || isDissolved(other) || !usesParentBrand(items.get(other).label, name || item.label)) continue;
      for (const file of currentLogos(other)) options.push({ file, item: other, how: `${match.how}, ${item.brands.includes(other) ? 'brand' : 'parent'}` });
    }
  }
  if (options.length) candidates.set(symbol, options.filter((option, i) => options.findIndex((p) => p.file === option.file) === i));
}
console.log(`Wikidata: ${[...matches.values()].filter((l) => l.length).length} of ${symbols.length} stocks matched, ${candidates.size} with a current logo file`);

const cache = existsSync(CACHE) ? JSON.parse(await readFile(CACHE, 'utf8')) : {};
const WEEK = 7 * 24 * 3600 * 1000;
async function commons(titles) {
  const url = new URL('https://commons.wikimedia.org/w/api.php');
  const params = {
    action: 'query', format: 'json', formatversion: '2', prop: 'imageinfo|templates', iiprop: 'extmetadata|size|mime|url|sha1',
    iiextmetadatafilter: 'LicenseShortName|Artist|Restrictions', tltemplates: [...Object.keys(TAGS), ...US_ONLY].map((t) => `Template:${t}`).join('|'), tllimit: 'max',
    titles: titles.join('|'),
  };
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await requestWithBackoff('Commons', () => fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(30000) }));
  await sleep(3000);
  return response.json();
}
const files = [...new Set([...candidates.values()].flat().map((option) => option.file))].filter((file) => /\.svg$/i.test(file) && !deniedFiles.has(file));
const unknown = files.filter((file) => !(cache[file] && Date.now() - cache[file].at < WEEK));
console.log(`Commons: ${files.length} SVG files to check, ${unknown.length} not checked this week`);
for (const part of chunks(unknown, 50)) {
  const json = await commons(part.map((file) => `File:${file}`));
  const original = new Map((json.query.normalized ?? []).map((n) => [n.to, n.from]));
  for (const page of json.query.pages) {
    const file = (original.get(page.title) ?? page.title).replace(/^File:/, '');
    const info = page.imageinfo?.[0];
    const meta = info?.extmetadata ?? {};
    cache[file] = {
      at: Date.now(), missing: !info, licence: meta.LicenseShortName?.value ?? null,
      usOnly: (page.templates ?? []).some((t) => US_ONLY.includes(t.title.replace(/^Template:/, ''))),
      tags: [...new Set((page.templates ?? []).map((t) => TAGS[t.title.replace(/^Template:/, '')]).filter(Boolean))],
      artist: (meta.Artist?.value ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 120) || null,
      mime: info?.mime, size: info?.size, url: info?.url, page: info?.descriptionurl, sha1: info?.sha1,
    };
  }
  await writeFile(CACHE, JSON.stringify(cache));
}

function rejectionReason(info) {
  if (info.missing) return 'missing';
  if (!['Public domain', 'CC0'].includes(info.licence)) return `licence ${info.licence}`;
  if (!info.tags.length) return 'no accepted copyright tag';
  if (info.usOnly) return 'public domain in the US only';
  if (info.mime !== 'image/svg+xml') return info.mime;
  if (info.size > MAX_BYTES) return `${Math.round(info.size / 1024)} KB`;
  return null;
}

const accepted = new Map();
const refused = new Map();
for (const file of files) {
  const info = cache[file];
  const reason = rejectionReason(info);
  if (reason) {
    refused.set(file, reason);
    continue;
  }
  accepted.set(file, {
    id: info.sha1.slice(0, 8), url: info.url, page: info.page, artist: info.artist,
    licence: `${info.licence} (${info.tags.join(', ')})`,
  });
}
console.log(`Commons: ${accepted.size} of ${files.length} files are free logos in SVG`);

function sanitise(svg) {
  // Illustrator files name their namespaces in the DOCTYPE ("&ns_svg;"), so those names are written out first.
  const entities = new Map([...svg.matchAll(/<!ENTITY\s+([\w.-]+)\s+"([^"<>]*)"\s*>/g)].map((m) => [m[1], m[2]]));
  let out = svg
    .replace(/<!DOCTYPE[^[>]*(\[[\s\S]*?\])?\s*>/i, '')
    .replace(/&([\w.-]+);/g, (ref, name) => entities.get(name) ?? ref)
    .replace(/<\?xml[\s\S]*?\?>|<!--[\s\S]*?-->/gi, '')
    .replace(/<(script|foreignObject|metadata)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(script|foreignObject|metadata)\b[^>]*\/>/gi, '')
    .replace(/\s(sodipodi|inkscape):[\w-]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/\s(xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '')
    .replace(/@import[^;]*;?/gi, '')
    .trim();
  // Editor elements nest (a namedview holds grids), so the innermost go first.
  for (let before = ''; before !== out;) {
    before = out;
    out = out.replace(/<((?:sodipodi|inkscape):[\w-]+)\b[^>]*\/>/gi, '').replace(/<((?:sodipodi|inkscape):[\w-]+)\b[^>]*>(?:(?!<\1\b)[\s\S])*?<\/\1\s*>/gi, '');
  }
  // Raster pictures make a blurred logo; such files are left out.
  if (/<image\b/i.test(out)) return null;
  const root = out.match(/<svg\b[^>]*>/i)?.[0];
  if (!root) return null;
  if (!/viewBox=/i.test(root)) {
    const size = (name) => Number(root.match(new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)(px)?\\s*["']`, 'i'))?.[1]);
    const [w, h] = [size('width'), size('height')];
    if (!(w > 0 && h > 0)) return null;
    out = out.replace(root, root.replace(/<svg/i, `<svg viewBox="0 0 ${w} ${h}"`));
  }
  return out;
}

const viewBox = (svg) => svg.match(/<svg\b[^>]*\sviewBox\s*=\s*["']([^"']*)["']/i)?.[1].trim().split(/[\s,]+/).map(Number);
const round = (n) => Math.round(n * 100) / 100;
const withBox = (svg, [x, y, w, h]) => svg.replace(/<svg\b[^>]*>/i, (root) => root
  .replace(/\s(width|height|x|y|preserveAspectRatio|viewBox)\s*=\s*("[^"]*"|'[^']*')/gi, '')
  .replace(/^<([\w:]+)/, `<$1 viewBox="${round(x)} ${round(y)} ${round(w)} ${round(h)}" width="${round(w)}" height="${round(h)}"`));

// Letters set in a font look different on every visitor's machine; logos are taken only with their letters drawn.
const setInFont = (svg) => [...svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text\s*>/gi)].some((m) => m[1].replace(/<[^>]*>/g, '').trim() !== '');

// What a browser shows of the file: the viewBox widened (or narrowed) to the width and height it declares.
function visibleBox(svg) {
  const box = viewBox(svg);
  if (!box || box.length !== 4 || !box.every(Number.isFinite) || !(box[2] > 0 && box[3] > 0)) return null;
  const root = svg.match(/<svg\b[^>]*>/i)[0];
  const size = (name) => Number(root.match(new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)\\s*(px|pt|mm|cm|in)?\\s*["']`, 'i'))?.[1]);
  const [W, H] = [size('width'), size('height')];
  const ratio = root.match(/\spreserveAspectRatio\s*=\s*["']([^"']*)["']/i)?.[1] ?? 'xMidYMid meet';
  if (!(W > 0 && H > 0) || /none/.test(ratio)) return box;
  const scale = (/slice/.test(ratio) ? Math.max : Math.min)(W / box[2], H / box[3]);
  const [vw, vh] = [W / scale, H / scale];
  const align = (axis) => (ratio.includes(`${axis}Min`) ? 0 : ratio.includes(`${axis}Max`) ? 1 : 0.5);
  return [box[0] + (box[2] - vw) * align('x'), box[1] + (box[3] - vh) * align('Y'), vw, vh];
}

await mkdir(LOGOS, { recursive: true });
const present = new Set((await readdir(LOGOS)).filter((file) => file.endsWith('.svg')).map((file) => file.slice(0, -4)));

async function download(url) {
  const response = await requestWithBackoff('upload.wikimedia.org', () => fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(30000) }));
  return response.text();
}
for (const [file, logo] of accepted) {
  if (present.has(logo.id)) continue;
  try {
    const svg = sanitise(await download(logo.url));
    if (!svg) throw new Error('not a usable SVG');
    await writeFile(join(LOGOS, `${logo.id}.svg`), `${svg}\n`);
    present.add(logo.id);
  } catch (error) {
    console.warn(`  ${file}: ${error.message}`);
    refused.set(file, error.message);
    accepted.delete(file);
  } finally {
    await sleep(2000);
  }
}

let chromium = null;
try {
  chromium = createRequire(import.meta.url)('playwright').chromium;
} catch {
  console.warn('Playwright is not installed: logos keep their own margins and are shown as masks unless logo-modes.json says otherwise.');
}
const measure = async ({ svg, frame }) => {
  const image = new Image();
  image.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
  try { await image.decode(); } catch { return null; }
  const scale = 1600 / Math.max(frame[2], frame[3]);
  const [w, h] = [Math.ceil(frame[2] * scale), Math.ceil(frame[3] * scale)];
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, w, h);
  const { data } = context.getImageData(0, 0, w, h);
  // The shown part is the middle half of the frame in each direction.
  const [sx0, sy0, sx1, sy1] = [Math.floor(w / 4), Math.floor(h / 4), Math.ceil((w * 3) / 4), Math.ceil((h * 3) / 4)];
  let [x0, y0, x1, y1, outside, solid, light, sum] = [w, h, -1, -1, 0, 0, 0, 0];
  const luminance = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (data[i + 3] < 32) continue;
    if (x < sx0 || x >= sx1 || y < sy0 || y >= sy1) { outside++; continue; }
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    sum += data[i] + data[i + 1] + data[i + 2] + data[i + 3];
    if (data[i + 3] < 200) continue;
    solid++;
    if (data[i] > 225 && data[i + 1] > 225 && data[i + 2] > 225) light++;
    if (solid % 7 === 0) luminance.push((0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255);
  }
  if (x1 < 0) return null;
  // How much of its box the drawing fills, and how much of it stands apart from its main colour.
  luminance.sort((a, b) => a - b);
  const median = luminance[Math.floor(luminance.length / 2)] ?? 0;
  const contrast = luminance.length ? luminance.filter((l) => Math.abs(l - median) > 0.3).length / luminance.length : 0;
  const fill = solid / ((x1 + 1 - x0) * (y1 + 1 - y0));
  const edge = 2;
  const touches = x0 - sx0 < edge || y0 - sy0 < edge || sx1 - 1 - x1 < edge || sy1 - 1 - y1 < edge;
  return {
    box: [(x0 - sx0) / scale, (y0 - sy0) / scale, (x1 + 1 - x0) / scale, (y1 + 1 - y0) / scale],
    light: solid ? light / solid : 0, fill, contrast, solid, sum, cut: touches && outside > 0.01 * solid,
  };
};
const measured = new Map();
if (chromium) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [file, { id }] of accepted) {
    if (measured.has(id)) continue;
    const path = join(LOGOS, `${id}.svg`);
    let original = (await readFile(path, 'utf8')).trim();
    const shown = visibleBox(original);
    if (!shown) {
      console.warn(`  ${file}: no usable size`);
      refused.set(file, 'no size');
      accepted.delete(file);
      continue;
    }
    // Drawn in a frame twice as large, to see whether the drawing runs past the edges of what is shown.
    const frame = [shown[0] - shown[2] / 2, shown[1] - shown[3] / 2, shown[2] * 2, shown[3] * 2];
    const draw = (svg) => page.evaluate(measure, { svg: withBox(svg, frame), frame });
    let result = await draw(original);
    // Text set in a font: kept only when it does not show (a note left outside the drawing), and then removed.
    if (result && setInFont(original)) {
      const bare = original.replace(/<text\b[\s\S]*?<\/text\s*>/gi, '');
      const without = await draw(bare);
      if (!without || Math.abs(without.solid - result.solid) > 0.002 * result.solid || Math.abs(without.sum - result.sum) > 0.002 * result.sum) {
        console.warn(`  ${file}: letters set in a font`);
        refused.set(file, 'letters set in a font');
        accepted.delete(file);
        continue;
      }
      [original, result] = [bare, without];
    }
    // Nothing drawn, or a drawing cut off at the edge of what the file shows: left out.
    if (!result || result.cut) {
      console.warn(`  ${file}: ${result ? 'drawing runs past the edge of the file' : 'draws nothing'}`);
      refused.set(file, result ? 'cut off' : 'empty');
      accepted.delete(file);
      continue;
    }
    const [x, y, w, h] = result.box;
    const pad = Math.max(w, h) * 0.02;
    const cropped = [shown[0] + x - pad, shown[1] + y - pad, w + 2 * pad, h + 2 * pad];
    await writeFile(path, `${withBox(original, cropped)}\n`);
    // A one-colour mask keeps only the outline of what is drawn: fine for lettering and marks of one colour, but
    // light lettering on a coloured shape, or a filled shape with lettering of another colour, becomes a blot.
    const badge = (result.light > 0.04 && result.light < 0.9) || (result.fill > 0.45 && result.contrast > 0.04);
    measured.set(id, { ratio: round(cropped[2] / cropped[3]), badge });
  }
  await browser.close();
}
const ratioOf = async (id) => {
  if (measured.has(id)) return measured.get(id).ratio;
  const box = viewBox(await readFile(join(LOGOS, `${id}.svg`), 'utf8'));
  return box ? round(box[2] / box[3]) : 3;
};

const chosen = new Map();
for (const [symbol, options] of candidates) {
  const option = options.find(({ file }) => accepted.has(file) && present.has(accepted.get(file).id));
  if (option) chosen.set(symbol, option);
}
const usedFiles = new Map();
for (const { file } of chosen.values()) usedFiles.set(file, accepted.get(file));
const modeOf = (file, id) => modeOverrides[file] ?? (measured.get(id)?.badge ? 'badge' : 'mask');
const credits = [...usedFiles].map(([file, { id, page, licence, artist }]) => ({ id, file, page, licence, ...(artist ? { author: artist } : {}), mode: modeOf(file, id) }))
  .sort((a, b) => a.id.localeCompare(b.id))
  .filter((credit, i, all) => all.findIndex((d) => d.id === credit.id) === i);
await writeFile(join(LOGOS, 'credits.json'), `[\n${credits.map((credit) => JSON.stringify(credit)).join(',\n')}\n]\n`);
const used = new Set(credits.map((credit) => credit.id));
for (const id of present) if (!used.has(id)) await unlink(join(LOGOS, `${id}.svg`));

const creditOf = new Map(credits.map((credit) => [credit.id, credit]));
for (const [symbol, entry] of Object.entries(meta.stocks)) {
  delete entry.logo;
  delete entry.logoRatio;
  delete entry.logoMode;
  const option = chosen.get(symbol);
  if (!option) continue;
  const { id } = accepted.get(option.file);
  entry.logo = id;
  entry.logoRatio = await ratioOf(id);
  if (creditOf.get(id).mode === 'badge') entry.logoMode = 'badge';
}
const lines = Object.keys(meta.stocks).sort().map((key) => `${JSON.stringify(key)}:${JSON.stringify(meta.stocks[key])}`).join(',\n');
await writeFile(META, `{"built":${JSON.stringify(meta.built)},"sharesAsOf":${JSON.stringify(meta.sharesAsOf)},"stocks":{\n${lines}\n}}\n`);
console.log(`${used.size} logo files (${credits.filter((credit) => credit.mode === 'badge').length} as badges); ${chosen.size} stocks have a logo`);

const escapeHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
const rows = await Promise.all([...chosen].sort(([a], [b]) => a.localeCompare(b)).map(async ([symbol, option]) => {
  const { id } = accepted.get(option.file);
  const data = `data:image/svg+xml;base64,${(await readFile(join(LOGOS, `${id}.svg`))).toString('base64')}`;
  const { mode } = creditOf.get(id);
  const item = items.get(option.item);
  const flag = !sameCompanyName(item.label, nameOf(symbol)) || option.how !== 'isin' && option.how !== 'ticker' && option.how !== 'wiki';
  return `<figure class="${flag ? 'flag' : ''}"><div><i class="l ${mode}" style="--l:url('${data}');--r:${meta.stocks[symbol].logoRatio}"></i><i class="d ${mode}" style="--l:url('${data}');--r:${meta.stocks[symbol].logoRatio}"></i><img src="${data}" alt=""></div>
<figcaption><b>${escapeHtml(symbol)}</b> ${escapeHtml(nameOf(symbol))}<br>${escapeHtml(option.item)} ${escapeHtml(item.label)} · ${escapeHtml(option.how)} · ${mode}<br><small>${escapeHtml(option.file)}</small></figcaption></figure>`;
}));
await writeFile(SHEET, `<!doctype html><meta charset="utf-8"><style>
body{font:11px system-ui;margin:12px;display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px}
figure{margin:0;padding:4px;border:1px solid #ddd}figure.flag{border-color:#e08000;background:#fff6e8}
div{display:grid;grid-template-columns:1fr 1fr 1fr;gap:3px;align-items:center}
i{display:flex;align-items:center;justify-content:center;height:44px}i.l{background:#9fd3b8;color:#0e1014}i.d{background:#a23a33;color:#fff}
i::before{content:"";display:block;height:calc(20px * clamp(.6, sqrt(2.6 / var(--r)), 1.5));aspect-ratio:var(--r);max-width:90%;background:currentColor;-webkit-mask:var(--l) center/contain no-repeat;mask:var(--l) center/contain no-repeat}
i.badge::before{box-sizing:content-box;padding:2px 4px;border-radius:3px;background:#fff var(--l) center/contain no-repeat;background-origin:content-box;-webkit-mask:none;mask:none}
img{max-width:100%;max-height:44px;justify-self:center;background:repeating-conic-gradient(#eee 0 25%,#fff 0 50%) 0 0/10px 10px}
figcaption{margin-top:3px;overflow:hidden;text-overflow:ellipsis}small{color:#777}</style>${rows.join('\n')}`);
console.log(`Contact sheet: ${SHEET}`);

await writeFile(join(tmpdir(), 'heatmap-logos-refused.json'), JSON.stringify(Object.fromEntries(refused), null, 1));
