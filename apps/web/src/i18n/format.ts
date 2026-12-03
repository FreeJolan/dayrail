// ERD §9.7 Intl red lines: never concatenate date/time strings; take
// month and weekday names from Intl, not hand-written tables. These
// helpers memoize `Intl.*Format` instances per (locale, options) —
// construction is a noticeable cost when done on every render.
//
// Pass `useIntlLocale()` from components so they re-render on a
// language switch; non-React callers may omit the locale and get the
// current UI language.

import { intlLocale } from './index';

const dtfCache = new Map<string, Intl.DateTimeFormat>();
const rtfCache = new Map<string, Intl.RelativeTimeFormat>();
const nfCache = new Map<string, Intl.NumberFormat>();
const lfCache = new Map<string, Intl.ListFormat>();

export function dateTimeFormat(
  options: Intl.DateTimeFormatOptions,
  locale: string = intlLocale(),
): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let f = dtfCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, options);
    dtfCache.set(key, f);
  }
  return f;
}

export function formatDate(
  date: Date | number,
  options: Intl.DateTimeFormatOptions,
  locale?: string,
): string {
  return dateTimeFormat(options, locale).format(date);
}

/** `YYYY-MM-DD` (local calendar date) → Date at local midnight. */
export function isoDateToLocal(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

export function formatIsoDate(
  iso: string,
  options: Intl.DateTimeFormatOptions,
  locale?: string,
): string {
  return formatDate(isoDateToLocal(iso), options, locale);
}

export function formatDateRange(
  start: Date | number,
  end: Date | number,
  options: Intl.DateTimeFormatOptions,
  locale?: string,
): string {
  return dateTimeFormat(options, locale).formatRange(start, end);
}

/** e.g. "3 minutes ago" / "3 分钟前"; `numeric: 'auto'` gives "yesterday". */
export function formatRelativeTime(
  value: number,
  unit: Intl.RelativeTimeFormatUnit,
  locale: string = intlLocale(),
  numeric: 'always' | 'auto' = 'always',
): string {
  const key = `${locale}|${numeric}`;
  let f = rtfCache.get(key);
  if (!f) {
    f = new Intl.RelativeTimeFormat(locale, { numeric });
    rtfCache.set(key, f);
  }
  return f.format(value, unit);
}

export function formatNumber(
  value: number,
  options: Intl.NumberFormatOptions = {},
  locale: string = intlLocale(),
): string {
  const key = `${locale}|${JSON.stringify(options)}`;
  let f = nfCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, options);
    nfCache.set(key, f);
  }
  return f.format(value);
}

/** "A, B and C" / "A、B和C". */
export function formatList(
  items: string[],
  type: 'conjunction' | 'disjunction' = 'conjunction',
  locale: string = intlLocale(),
): string {
  const key = `${locale}|${type}`;
  let f = lfCache.get(key);
  if (!f) {
    f = new Intl.ListFormat(locale, { style: 'long', type });
    lfCache.set(key, f);
  }
  return f.format(items);
}
