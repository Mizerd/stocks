import type { ExchangeId, Market } from './types';

export interface Exchange {
  id: ExchangeId;
  name: string;
  short: string;
  timezone: string;
  open: string;
  close: string;
  holidays: string[];
}

// Full-day closures for 2026 and 2027. Extend this list once a year.
const US_HOLIDAYS = [
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03',
  '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05',
  '2027-09-06', '2027-11-25', '2027-12-24',
];
const EURONEXT_HOLIDAYS = [
  '2026-01-01', '2026-04-03', '2026-04-06', '2026-05-01', '2026-12-25',
  '2027-01-01', '2027-03-26', '2027-03-29', '2027-12-25',
];
const COPENHAGEN_HOLIDAYS = [
  '2026-01-01', '2026-04-02', '2026-04-03', '2026-04-06', '2026-05-14', '2026-05-15', '2026-05-25',
  '2026-06-05', '2026-12-24', '2026-12-25', '2026-12-31',
  '2027-01-01', '2027-03-25', '2027-03-26', '2027-03-29', '2027-05-06', '2027-05-07', '2027-05-17',
  '2027-12-24', '2027-12-31',
];
const HELSINKI_HOLIDAYS = [
  '2026-01-01', '2026-01-06', '2026-04-03', '2026-04-06', '2026-05-01', '2026-05-14', '2026-06-19',
  '2026-12-24', '2026-12-25', '2026-12-31',
  '2027-01-01', '2027-01-06', '2027-03-26', '2027-03-29', '2027-05-06', '2027-06-25', '2027-12-06',
  '2027-12-24', '2027-12-31',
];
const STOCKHOLM_HOLIDAYS = [
  '2026-01-01', '2026-01-06', '2026-04-03', '2026-04-06', '2026-05-01', '2026-05-14', '2026-06-19',
  '2026-12-24', '2026-12-25', '2026-12-31',
  '2027-01-01', '2027-01-06', '2027-03-26', '2027-03-29', '2027-05-06', '2027-06-25', '2027-12-24',
  '2027-12-31',
];
const RIGA_HOLIDAYS = [
  '2026-01-01', '2026-04-03', '2026-04-06', '2026-05-01', '2026-05-04', '2026-06-23', '2026-06-24',
  '2026-11-18', '2026-12-24', '2026-12-25', '2026-12-31',
  '2027-01-01', '2027-03-26', '2027-03-29', '2027-05-04', '2027-06-23', '2027-06-24', '2027-11-18',
  '2027-12-24', '2027-12-31',
];
const VILNIUS_HOLIDAYS = [
  '2026-01-01', '2026-02-16', '2026-03-11', '2026-04-03', '2026-04-06', '2026-05-01', '2026-05-14',
  '2026-06-24', '2026-07-06', '2026-12-24', '2026-12-25', '2026-12-31',
  '2027-01-01', '2027-02-16', '2027-03-11', '2027-03-26', '2027-03-29', '2027-05-06', '2027-06-24',
  '2027-07-06', '2027-11-01', '2027-11-02', '2027-12-24', '2027-12-31',
];
const TALLINN_HOLIDAYS = [
  '2026-01-01', '2026-02-24', '2026-04-03', '2026-04-06', '2026-05-01', '2026-05-14', '2026-06-23',
  '2026-06-24', '2026-08-20', '2026-12-24', '2026-12-25', '2026-12-31',
  '2027-01-01', '2027-02-24', '2027-03-26', '2027-03-29', '2027-05-06', '2027-06-23', '2027-06-24',
  '2027-08-20', '2027-12-24', '2027-12-31',
];

export const EXCHANGES: Record<ExchangeId, Exchange> = {
  XNAS: { id: 'XNAS', name: 'Nasdaq', short: 'Nasdaq', timezone: 'America/New_York', open: '09:30', close: '16:00', holidays: US_HOLIDAYS },
  XNYS: { id: 'XNYS', name: 'New York Stock Exchange', short: 'NYSE', timezone: 'America/New_York', open: '09:30', close: '16:00', holidays: US_HOLIDAYS },
  XAMS: { id: 'XAMS', name: 'Euronext Amsterdam', short: 'Euronext Amsterdam', timezone: 'Europe/Amsterdam', open: '09:00', close: '17:30', holidays: EURONEXT_HOLIDAYS },
  XPAR: { id: 'XPAR', name: 'Euronext Paris', short: 'Euronext Paris', timezone: 'Europe/Paris', open: '09:00', close: '17:30', holidays: EURONEXT_HOLIDAYS },
  XMIL: { id: 'XMIL', name: 'Euronext Milan', short: 'Euronext Milan', timezone: 'Europe/Rome', open: '09:00', close: '17:30', holidays: EURONEXT_HOLIDAYS },
  XCSE: { id: 'XCSE', name: 'Nasdaq Copenhagen', short: 'Nasdaq Copenhagen', timezone: 'Europe/Copenhagen', open: '09:00', close: '17:00', holidays: COPENHAGEN_HOLIDAYS },
  XHEL: { id: 'XHEL', name: 'Nasdaq Helsinki', short: 'Nasdaq Helsinki', timezone: 'Europe/Helsinki', open: '10:00', close: '18:30', holidays: HELSINKI_HOLIDAYS },
  XSTO: { id: 'XSTO', name: 'Nasdaq Stockholm', short: 'Nasdaq Stockholm', timezone: 'Europe/Stockholm', open: '09:00', close: '17:30', holidays: STOCKHOLM_HOLIDAYS },
  XLIT: { id: 'XLIT', name: 'Nasdaq Vilnius', short: 'Nasdaq Vilnius', timezone: 'Europe/Vilnius', open: '10:00', close: '16:00', holidays: VILNIUS_HOLIDAYS },
  XRIS: { id: 'XRIS', name: 'Nasdaq Riga', short: 'Nasdaq Riga', timezone: 'Europe/Riga', open: '10:00', close: '16:00', holidays: RIGA_HOLIDAYS },
  XTAL: { id: 'XTAL', name: 'Nasdaq Tallinn', short: 'Nasdaq Tallinn', timezone: 'Europe/Tallinn', open: '10:00', close: '16:00', holidays: TALLINN_HOLIDAYS },
};

// US shares trade from 04:00 New York time, before the regular session opens.
export const US_PREMARKET_OPEN = '04:00';

export const MARKET_EXCHANGES: Record<Market, ExchangeId[]> = {
  us: ['XNAS', 'XNYS'],
  nordic: ['XCSE', 'XHEL', 'XSTO'],
  euronext: ['XAMS', 'XPAR', 'XMIL'],
  baltic: ['XLIT', 'XRIS', 'XTAL'],
};
export const MARKETS = Object.keys(MARKET_EXCHANGES) as Market[];

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timezone: string) {
  let format = formatters.get(timezone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23',
    });
    formatters.set(timezone, format);
  }
  return format;
}

export function zonedParts(date: Date, timezone: string) {
  const parts = formatter(timezone).formatToParts(date);
  const readPart = (type: string) => parts.find((part) => part.type === type)!.value;
  return {
    day: `${readPart('year')}-${readPart('month')}-${readPart('day')}`,
    weekday: readPart('weekday'),
    minutes: Number(readPart('hour')) * 60 + Number(readPart('minute')),
  };
}

export function zonedTime(day: string, hhmm: string, timezone: string): Date {
  const guess = new Date(`${day}T${hhmm}:00Z`);
  const shown = zonedParts(guess, timezone);
  const shownAsUtc = new Date(`${shown.day}T00:00:00Z`).getTime() + shown.minutes * 60000;
  return new Date(guess.getTime() - (shownAsUtc - guess.getTime()));
}

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

function isTradingDay(exchange: Exchange, day: string, weekday: string) {
  return weekday !== 'Sat' && weekday !== 'Sun' && !exchange.holidays.includes(day);
}

export interface SessionState {
  exchange: Exchange;
  isOpen: boolean;
  // Share of the session that has elapsed, 0..1.
  progress: number;
  opensAt: Date;
  closesAt: Date;
}

export function sessionState(exchange: Exchange, now: Date): SessionState {
  const local = zonedParts(now, exchange.timezone);
  const open = toMinutes(exchange.open);
  const close = toMinutes(exchange.close);
  const tradingToday = isTradingDay(exchange, local.day, local.weekday);
  const isOpen = tradingToday && local.minutes >= open && local.minutes < close;

  // Today's session if it has not finished yet, otherwise the next trading day's.
  let day = local.day;
  if (!tradingToday || local.minutes >= close) {
    let probe = zonedTime(local.day, '12:00', exchange.timezone);
    for (let i = 0; i < 10; i++) {
      probe = new Date(probe.getTime() + 24 * 3600 * 1000);
      const candidate = zonedParts(probe, exchange.timezone);
      if (isTradingDay(exchange, candidate.day, candidate.weekday)) {
        day = candidate.day;
        break;
      }
    }
  }
  return {
    exchange,
    isOpen,
    progress: isOpen ? (local.minutes - open) / (close - open) : 0,
    opensAt: zonedTime(day, exchange.open, exchange.timezone),
    closesAt: zonedTime(day, exchange.close, exchange.timezone),
  };
}

// The latest session that has started by `now`: today's once the bell has rung, else the one before.
export function latestSession(exchange: Exchange, now: Date): { opens: Date; closes: Date } {
  let probe = now;
  for (let i = 0; i < 10; i++) {
    const local = zonedParts(probe, exchange.timezone);
    if (isTradingDay(exchange, local.day, local.weekday)) {
      const opens = zonedTime(local.day, exchange.open, exchange.timezone);
      if (opens <= now) return { opens, closes: zonedTime(local.day, exchange.close, exchange.timezone) };
    }
    probe = new Date(zonedTime(local.day, '12:00', exchange.timezone).getTime() - 24 * 3600 * 1000);
  }
  return { opens: now, closes: now };
}

export function lastSessionTime(exchange: Exchange, now: Date): Date {
  const { closes } = latestSession(exchange, now);
  return closes < now ? closes : now;
}

export const isCurrentQuote = (exchange: Exchange, time: string, now: Date) =>
  new Date(time) >= latestSession(exchange, now).opens;

export function tradingDayOfYear(exchange: Exchange, now: Date): number {
  const today = zonedParts(now, exchange.timezone).day;
  let count = 0;
  const cursor = new Date(`${today.slice(0, 4)}-01-01T12:00:00Z`);
  for (;;) {
    const day = cursor.toISOString().slice(0, 10);
    if (day > today) return count;
    const weekday = cursor.getUTCDay();
    if (weekday !== 0 && weekday !== 6 && !exchange.holidays.includes(day)) count++;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
}
