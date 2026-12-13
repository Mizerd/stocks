import type { Lang } from '../config/brand';
import { useSettings } from '../settings';

export const DASH = '—';
const MINUS = '−';
const NBSP = ' ';

const LOCALE: Record<Lang, string> = { lt: 'lt-LT', en: 'en-US' };
const LT_MONTHS = ['sau.', 'vas.', 'kov.', 'bal.', 'geg.', 'bir.', 'lie.', 'rgp.', 'rgs.', 'spa.', 'lap.', 'gru.'];
const BIG_UNITS: Record<Lang, [number, string][]> = {
  lt: [[1e12, `${NBSP}trln.`], [1e9, `${NBSP}mlrd.`], [1e6, `${NBSP}mln.`], [1e3, `${NBSP}tūkst.`]],
  en: [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']],
};

const formatters = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();

function numberFormat(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `number ${locale} ${JSON.stringify(options)}`;
  if (!formatters.has(key)) formatters.set(key, new Intl.NumberFormat(locale, options));
  return formatters.get(key) as Intl.NumberFormat;
}

function dateFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `date ${locale} ${JSON.stringify(options)}`;
  if (!formatters.has(key)) formatters.set(key, new Intl.DateTimeFormat(locale, options));
  return formatters.get(key) as Intl.DateTimeFormat;
}

export function createFormat(lang: Lang) {
  const locale = LOCALE[lang];

  function num(value: number | null | undefined, decimals = 2, maxDecimals = decimals): string {
    if (value == null || !Number.isFinite(value)) return DASH;
    const text = numberFormat(locale, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: maxDecimals,
    }).format(Math.abs(value));
    // Intl would print "-0.00" for tiny negatives; only sign what still shows as non-zero.
    const isZero = Number(Math.abs(value).toFixed(maxDecimals)) === 0;
    return value < 0 && !isZero ? MINUS + text : text;
  }

  function signed(value: number | null | undefined, decimals = 2, maxDecimals = decimals): string {
    const text = num(value, decimals, maxDecimals);
    return value != null && value > 0 && Number(value.toFixed(maxDecimals)) !== 0 ? `+${text}` : text;
  }

  // Cheap shares (many Baltic ones trade under 10) need a third decimal.
  function price(value: number | null | undefined): string {
    return value != null && Math.abs(value) < 10 ? num(value, 2, 3) : num(value, 2);
  }

  function pct(value: number | null | undefined, decimals = 2): string {
    if (value == null || !Number.isFinite(value)) return DASH;
    return signed(value, decimals) + (lang === 'lt' ? `${NBSP}%` : '%');
  }

  function plainPct(value: number | null | undefined, decimals = 2): string {
    if (value == null || !Number.isFinite(value)) return DASH;
    return num(value, decimals) + (lang === 'lt' ? `${NBSP}%` : '%');
  }

  function big(value: number | null | undefined): string {
    if (value == null || !Number.isFinite(value)) return DASH;
    for (const [size, unit] of BIG_UNITS[lang]) {
      if (Math.abs(value) >= size) {
        const scaled = value / size;
        return num(scaled, 0, Math.abs(scaled) >= 100 ? 0 : Math.abs(scaled) >= 10 ? 1 : 2) + unit;
      }
    }
    return num(value, 0);
  }

  const isoDate = (dateValue: Date, timeZone?: string) =>
    dateFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone }).format(dateValue);

  function date(value: number | string | Date, timeZone?: string): string {
    const dateValue = new Date(value);
    if (lang === 'lt') return isoDate(dateValue, timeZone);
    return dateFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone }).format(dateValue);
  }

  function dateShort(value: number | string | Date, timeZone?: string): string {
    const dateValue = new Date(value);
    if (lang === 'lt') return isoDate(dateValue, timeZone).slice(5);
    return dateFormat('en-US', { month: 'short', day: 'numeric', timeZone }).format(dateValue);
  }

  function month(value: number | string | Date, withYear = false): string {
    const dateValue = new Date(value);
    // Intl prints Lithuanian short months as numbers in some browsers, so they are spelled out here.
    const name = lang === 'lt'
      ? LT_MONTHS[dateValue.getUTCMonth()]
      : dateFormat(locale, { month: 'short', timeZone: 'UTC' }).format(dateValue);
    if (!withYear) return name;
    return lang === 'lt' ? `${dateValue.getUTCFullYear()} ${name}` : `${name} ${dateValue.getUTCFullYear()}`;
  }

  function time(value: number | string | Date, timeZone?: string): string {
    return dateFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone })
      .format(new Date(value));
  }

  function weekdayDate(day: string): string {
    const options = lang === 'lt' ? { weekday: 'long', month: 'long' } as const : { weekday: 'short', month: 'short' } as const;
    return dateFormat(locale, { ...options, day: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
  }

  function longDate(value: Date): string {
    const text = dateFormat(lang === 'lt' ? 'lt-LT' : 'en-GB', {
      weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
    }).format(value);
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function stamp(value: string | number | Date): string {
    const dateValue = new Date(value);
    const sameDay = isoDate(dateValue) === isoDate(new Date());
    return sameDay ? time(dateValue) : `${dateShort(dateValue)} ${time(dateValue)}`;
  }

  return { num, signed, price, pct, plainPct, big, date, dateShort, month, time, weekdayDate, longDate, stamp };
}

export type Format = ReturnType<typeof createFormat>;

export function useFormat(): Format {
  const { lang } = useSettings();
  return createFormat(lang);
}

export const direction = (value: number | null | undefined) =>
  value == null || Math.abs(value) < 0.005 ? '' : value > 0 ? 'up' : 'dn';
