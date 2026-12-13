import { shortSymbol } from '../../shared/catalog';
import type { Listing } from '../../shared/types';

export function normalizeSearchText(text: string): string {
  return text.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function searchInstruments(query: string, listings: readonly Listing[]): Listing[] {
  const search = normalizeSearchText(query);
  if (!search) return [];

  const prefixMatches: Listing[] = [];
  const otherMatches: Listing[] = [];
  for (const listing of listings) {
    const symbol = normalizeSearchText(listing.symbol);
    const name = normalizeSearchText(listing.name);
    const isin = listing.kind === 'fund' ? normalizeSearchText(shortSymbol(listing.symbol)) : '';
    if (symbol.startsWith(search) || name.startsWith(search) || isin.startsWith(search)) {
      prefixMatches.push(listing);
    } else if (symbol.includes(search) || name.includes(search) || normalizeSearchText(listing.company ?? '').includes(search)) {
      otherMatches.push(listing);
    }
  }
  return [...prefixMatches, ...otherMatches].slice(0, 8);
}
