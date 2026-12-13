import { useSyncExternalStore } from 'react';
import { findInstrument, isFundSymbol, isSymbolShaped } from '../../shared/catalog';
import type { Listing } from '../../shared/types';

export interface ListEntry {
  symbol: string;
  quantity?: number;
  buyPrice?: number;
  buyDate?: string;
  note?: string;
}

export type SortKey = 'value' | 'gain' | 'gainPct' | 'day' | 'symbol';

export const LIST_KEY = 'myList.v1';
export const SORT_KEY = 'myListSort';
export const SORT_KEYS: SortKey[] = ['value', 'gain', 'gainPct', 'day', 'symbol'];
export const NOTE_MAX = 200;
const VERSION = 1;

const ALL_KEYS = ['lang', 'theme', 'colorBlind', 'lastStock', 'heatmapRegion', 'heatmapSize', LIST_KEY, SORT_KEY];

export function parseDecimal(text: string): number | null {
  let normalized = text.replace(/[\s  ]/g, '');
  if (normalized.includes(',') && normalized.includes('.')) {
    const thousands = normalized.lastIndexOf(',') > normalized.lastIndexOf('.') ? '.' : ',';
    normalized = normalized.replaceAll(thousands, '');
  }
  normalized = normalized.replace(',', '.');
  const value = Number(normalized);
  return /^\d+(\.\d+)?$|^\.\d+$/.test(normalized) && Number.isFinite(value) ? value : null;
}

export function validatePosition(quantityText: string, priceText: string, requirePosition = false) {
  const required = requirePosition || Boolean(quantityText.trim() || priceText.trim());
  const quantity = parseDecimal(quantityText);
  const buyPrice = parseDecimal(priceText);
  const errors: { quantity?: string; buyPrice?: string } = {};

  if (required) {
    if (!quantity) errors.quantity = quantityText.trim() ? 'portfolio.eNum' : 'portfolio.missingQuantity';
    if (!buyPrice) errors.buyPrice = priceText.trim() ? 'portfolio.eNum' : 'portfolio.missingPrice';
  }
  return { required, quantity, buyPrice, errors };
}

const positive = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined);

export function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

// The stock's current symbol, checked against the universe when it is given. Without it (the saved
// list is read before the universe loads) any well-formed symbol is kept, so nothing saved is lost.
function entrySymbol(symbol: unknown, universe: readonly Listing[] | null): string | null {
  if (typeof symbol !== 'string') return null;
  const instrument = findInstrument(symbol, universe ?? []);
  if (instrument) return instrument.kind !== 'index' ? instrument.symbol : null;
  const upper = symbol.trim().toUpperCase();
  return universe === null && (isSymbolShaped(upper) || isFundSymbol(upper)) ? upper : null;
}

export function cleanEntry(raw: unknown, universe: readonly Listing[] | null = null): ListEntry | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const item = raw as Record<string, unknown>;
  const symbol = entrySymbol(item.symbol, universe);
  if (!symbol) return null;
  const entry: ListEntry = { symbol };
  const quantity = positive(item.quantity);
  const buyPrice = positive(item.buyPrice);
  if (quantity) entry.quantity = quantity;
  if (buyPrice) entry.buyPrice = buyPrice;
  if (isDate(item.buyDate)) entry.buyDate = item.buyDate;
  if (typeof item.note === 'string' && item.note.trim()) entry.note = item.note.trim().slice(0, NOTE_MAX);
  return entry;
}

export interface ParsedList {
  entries: ListEntry[];
  skipped: number;
}

export function parseList(text: string | null, universe: readonly Listing[] | null = null): ParsedList {
  let data: unknown;
  try {
    data = JSON.parse(text ?? '');
  } catch {
    return { entries: [], skipped: 0 };
  }
  const file = data as { version?: unknown; entries?: unknown } | null;
  if (file?.version !== VERSION || !Array.isArray(file.entries)) return { entries: [], skipped: 0 };
  const entries: ListEntry[] = [];
  for (const raw of file.entries) {
    const entry = cleanEntry(raw, universe);
    if (entry && !entries.some((item) => item.symbol === entry.symbol)) entries.push(entry);
  }
  return { entries, skipped: file.entries.length - entries.length };
}

export function serializeList(entries: ListEntry[]): string {
  return JSON.stringify({ version: VERSION, entries });
}

export function upsert(entries: ListEntry[], entry: ListEntry): ListEntry[] {
  const exists = entries.some((item) => item.symbol === entry.symbol);
  return exists ? entries.map((item) => (item.symbol === entry.symbol ? entry : item)) : [...entries, entry];
}

function readList(): ListEntry[] {
  try {
    return parseList(localStorage.getItem(LIST_KEY)).entries;
  } catch {
    return [];
  }
}

let entries = readList();
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) listener();
}

function saveList(next: ListEntry[]) {
  entries = next;
  try {
    if (next.length) localStorage.setItem(LIST_KEY, serializeList(next));
    else localStorage.removeItem(LIST_KEY);
  } catch {
    // Storage can be blocked (private mode); the list then lasts for this visit.
  }
  notifyListeners();
}

function syncListFromStorage(event: StorageEvent) {
  if (event.key !== LIST_KEY && event.key !== null) return;
  entries = readList();
  notifyListeners();
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) window.addEventListener('storage', syncListFromStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('storage', syncListFromStorage);
  };
}

const actions = {
  add: (entry: ListEntry) => saveList(upsert(entries, entry)),
  remove: (symbol: string) => saveList(entries.filter((item) => item.symbol !== symbol)),
  restore: (entry: ListEntry, index: number) => {
    const rest = entries.filter((item) => item.symbol !== entry.symbol);
    saveList([...rest.slice(0, index), entry, ...rest.slice(index)]);
  },
  clear: () => saveList([]),
  importEntries: (imported: ListEntry[]) => saveList(imported.reduce(upsert, entries)),
};

export function useMyList() {
  return { entries: useSyncExternalStore(subscribe, () => entries), ...actions };
}

export function storedSort(): SortKey {
  try {
    const saved = localStorage.getItem(SORT_KEY) as SortKey | null;
    return saved && SORT_KEYS.includes(saved) ? saved : 'value';
  } catch {
    return 'value';
  }
}

export function storeSort(key: SortKey) {
  try {
    localStorage.setItem(SORT_KEY, key);
  } catch {
    // The order then lasts for this visit.
  }
}

export function deleteBrowserData() {
  try {
    for (const key of ALL_KEYS) localStorage.removeItem(key);
    sessionStorage.removeItem('lastStock');
  } catch {
    // Nothing could be stored in the first place.
  }
  entries = [];
  notifyListeners();
}
