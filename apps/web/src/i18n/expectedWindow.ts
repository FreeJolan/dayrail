// Expected-window label (ERD §5.5): "2026年11月" / "11月3日–5日" in
// Chinese, "November 2026" / "Nov 3 – 5" in English. Each date part
// comes from Intl; the catalog only supplies the range separator, so
// month names and order stay locale-correct (ERD §9.7 Intl rules).

import type { ExpectedWindow } from '@dayrail/core';
import { formatIsoDate } from './format';
import i18n, { intlLocale } from './index';

export function formatExpectedWindow(
  window: ExpectedWindow,
  locale: string = intlLocale(),
): string {
  const [sy, sm] = window.startDate.split('-').map(Number);
  const [ey, em] = window.endDate.split('-').map(Number);
  if (window.precision === 'month' && sy === ey && sm === em) {
    return formatIsoDate(window.startDate, { year: 'numeric', month: 'long' }, locale);
  }
  const monthDay: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
  if (window.precision === 'day') return formatIsoDate(window.startDate, monthDay, locale);

  let start: string;
  let end: string;
  if (sy !== ey) {
    const full: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric' };
    start = formatIsoDate(window.startDate, full, locale);
    end = formatIsoDate(window.endDate, full, locale);
  } else if (sm === em) {
    start = formatIsoDate(window.startDate, monthDay, locale);
    end = formatIsoDate(window.endDate, { day: 'numeric' }, locale);
  } else {
    start = formatIsoDate(window.startDate, monthDay, locale);
    end = formatIsoDate(window.endDate, monthDay, locale);
  }
  const lng = locale.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
  return i18n.t('common:dateRange', { start, end, lng });
}
