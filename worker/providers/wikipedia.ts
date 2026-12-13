import type { CompanyAbout, Instrument } from '../../shared/types';
import { cachedJson, cachedText } from '../http';

type Lang = 'lt' | 'en';
const DAY_SECONDS = 24 * 3600;

// Lithuanian articles the English page does not link to (Akola has no English article),
// or links to wrongly (Telia Lietuva points at its predecessor Omnitel): null keeps English.
const LT_TITLES: Record<string, string | null> = {
  'AKO1L.VS': 'Akola group',
  'TEL1L.VS': null,
};

const summaryUrl = (lang: Lang, title: string) =>
  `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replaceAll(' ', '_'))}`;

const langLinkUrl = (title: string) =>
  `https://en.wikipedia.org/w/api.php?action=query&prop=langlinks&lllang=lt&redirects=1&format=json&titles=${encodeURIComponent(title)}`;

// Wikipedia's REST page summary. Disambiguation pages and empty extracts are no use here.
export function parseSummary(body: string, lang: Lang): CompanyAbout | null {
  const page = JSON.parse(body);
  const extract = typeof page.extract === 'string' ? page.extract.replace(/\s+/g, ' ').trim() : '';
  const url = page.content_urls?.desktop?.page;
  if (page.type !== 'standard' || !extract || typeof url !== 'string' || !url.startsWith(`https://${lang}.wikipedia.org/`)) return null;
  return { extract, description: typeof page.description === 'string' ? page.description : null, url, lang };
}

export function parseLangLink(body: string): string | null {
  const pages = Object.values(JSON.parse(body).query?.pages ?? {}) as { langlinks?: { '*'?: string }[] }[];
  return pages[0]?.langlinks?.[0]?.['*'] ?? null;
}

const WIKIDATA = 'https://www.wikidata.org/w/api.php?format=json&action=';
// Wikidata items of the two US exchanges, for stocks found by name.
const EXCHANGE_ITEMS: Record<string, string> = { XNAS: 'Q82059', XNYS: 'Q13677' };

function isinOf(instrument: Instrument): string | undefined {
  if (instrument.provider === 'baltic') return instrument.providerId;
  if (instrument.provider === 'euronext') return instrument.providerId.split('-')[0];
  return instrument.isin;
}

export function wikidataQuery(instrument: Instrument): string | null {
  const isin = isinOf(instrument);
  if (isin) return `haswbstatement:P946=${isin}`;
  const exchange = EXCHANGE_ITEMS[instrument.exchange];
  return exchange ? `${instrument.name.replace(/[^\p{L}\p{N}&.' -]/gu, ' ')} haswbstatement:P414=${exchange}` : null;
}

export function parseSitelinks(body: any): { en: string | null; lt: string | null } {
  const entity = Object.values(body?.entities ?? {})[0] as { sitelinks?: Record<string, { title: string }> } | undefined;
  return { en: entity?.sitelinks?.enwiki?.title ?? null, lt: entity?.sitelinks?.ltwiki?.title ?? null };
}

async function wikidataTitles(instrument: Instrument) {
  const query = wikidataQuery(instrument);
  if (!query) return null;
  const search = await cachedJson(`${WIKIDATA}query&list=search&srlimit=2&srprop=&srsearch=${encodeURIComponent(query)}`, DAY_SECONDS);
  const hits = search?.query?.search ?? [];
  if (hits.length !== 1) return null;
  const item = encodeURIComponent(hits[0].title);
  return parseSitelinks(await cachedJson(`${WIKIDATA}wbgetentities&props=sitelinks&sitefilter=enwiki|ltwiki&ids=${item}`, DAY_SECONDS));
}

async function summary(lang: Lang, title: string): Promise<CompanyAbout | null> {
  return parseSummary(await cachedText(summaryUrl(lang, title), DAY_SECONDS), lang);
}

async function lithuanianTitle(instrument: Instrument): Promise<string | null> {
  if (instrument.symbol in LT_TITLES) return LT_TITLES[instrument.symbol];
  return instrument.wiki ? parseLangLink(await cachedText(langLinkUrl(instrument.wiki), DAY_SECONDS)) : null;
}

// Catalogue stocks name their article; other stocks are looked up on Wikidata.
export async function about(instrument: Instrument, lang: Lang): Promise<CompanyAbout | null> {
  const found = instrument.wiki ? null : await wikidataTitles(instrument).catch(() => null);
  if (lang === 'lt') {
    const local = await (found ? Promise.resolve(found.lt) : lithuanianTitle(instrument))
      .then((title) => (title ? summary('lt', title) : null))
      .catch(() => null);
    if (local) return local;
  }
  const english = instrument.wiki ?? found?.en;
  return english ? summary('en', english) : null;
}
