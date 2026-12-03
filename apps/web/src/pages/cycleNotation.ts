// Cycle notation (ERD §9.7 "C1 scheme"). Derivation by default —
// every Cycle is a 7-day Monday-anchored window with a `C{n}` label
// (ordinal within its startDate's month). Stored Cycle records (see
// core's `state.cycles`) overlay custom labels onto specific Mondays;
// the enumeration folds them in when passed.

import type { Cycle } from '@dayrail/core';
import { formatDate } from '@/i18n/format';
import { startOfWeekMonday, toIsoDate } from './cycleFromStore';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Local calendar-day addition. Millisecond arithmetic
 *  (`getTime() + n * DAY_MS`) is NOT equivalent for local-midnight
 *  dates: across a DST transition a week is 167 h or 169 h, so the
 *  result lands at 23:00 of the previous day (or 01:00), shifting
 *  the derived ISO date. `new Date(y, m, d + n)` renormalises in
 *  calendar space and always lands on local midnight. */
function addDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
}

/** First Monday on or after the 1st of `year`/`month` (1-12). */
function firstMondayOfMonth(year: number, month: number): Date {
  const first = new Date(year, month - 1, 1);
  const dow = first.getDay(); // 0 Sun .. 6 Sat
  const delta = dow === 0 ? 1 : (8 - dow) % 7; // days until next Monday (0 if already Mon)
  const d = new Date(first.getFullYear(), first.getMonth(), first.getDate() + delta);
  return d;
}

/** Derive the `C{n}` ordinal for a Monday within its startDate's month.
 *  The first Monday on or after the 1st of that month is C1. */
export function cycleNumberOfMonday(monday: Date): number {
  const firstMon = firstMondayOfMonth(monday.getFullYear(), monday.getMonth() + 1);
  // Both endpoints are local midnights, so the raw ms diff is "N days
  // ± 1 h" when a DST transition sits in between. Round (not floor)
  // recovers the exact calendar-day count — floor turned 167 h into
  // 6 days and stamped two consecutive weeks with the same C number.
  const diff = Math.round((monday.getTime() - firstMon.getTime()) / DAY_MS);
  return Math.floor(diff / 7) + 1;
}

/** Short label for a date's cycle: "4月 C2" in zh / "Apr C2" in en
 *  (ERD §9.7 Cycle selector). `month: 'short'` yields the numeric
 *  "4月" form in zh-CN and the abbreviation in en. Pass the current
 *  UI locale (`useIntlLocale()` / `intlLocale()`). */
export function cycleLabel(monday: Date, locale: string): string {
  const month = formatDate(monday, { month: 'short' }, locale);
  return `${month} C${cycleNumberOfMonday(monday)}`;
}

/** Short range label: `Apr 13 – Apr 19` / `4月13日 – 4月19日`. */
export function cycleRangeLabel(monday: Date, locale: string): string {
  const end = addDays(monday, 6);
  const fmt = (d: Date) => formatDate(d, { month: 'short', day: '2-digit' }, locale);
  return `${fmt(monday)} – ${fmt(end)}`;
}

/** Month-grouped list of Cycles centered on `anchor`.
 *  Range: `past` weeks before + the anchor's Cycle + `future` weeks after.
 *  Output preserves calendar order and groups by (year, month) of each
 *  Cycle's startDate (matching §9.7 "month wins for cross-month" rule). */
export interface CycleEntry {
  monday: Date;
  startIso: string; // YYYY-MM-DD
  endIso: string;
  cycleLabel: string; // "4月 C2"
  rangeLabel: string; // "Apr 13 – Apr 19"
  isCurrent: boolean;
  /** User-set label if the week has a stored Cycle record, else
   *  undefined. Surfaces in the picker as primary text. */
  customLabel?: string;
  /** Stored Cycle id — lets the picker dispatch remove / edit
   *  without rebuilding it. Undefined for default (unlabeled) weeks. */
  storedCycleId?: string;
}

export interface CycleMonthGroup {
  year: number;
  month: number; // 1-12
  label: string; // "2026年4月" / "Apr 2026"
  entries: CycleEntry[];
}

export function enumerateCycles(
  anchor: Date,
  /** Current UI locale for month labels (`useIntlLocale()`). */
  locale: string,
  {
    past = 8,
    future = 8,
    cycles,
  }: {
    past?: number;
    future?: number;
    /** Store's `cycles` map. When supplied, any Monday that has a
     *  stored record gets its label + id threaded into the entry. */
    cycles?: Record<string, Cycle>;
  } = {},
): CycleMonthGroup[] {
  const anchorMonday = startOfWeekMonday(anchor);
  const todayMonday = startOfWeekMonday(new Date());
  const todayMondayIso = toIsoDate(todayMonday);

  const entries: CycleEntry[] = [];
  for (let i = -past; i <= future; i++) {
    // Calendar-day stepping: ms stepping drifted off local midnight
    // across DST, producing Sunday-23:00 "Mondays" whose startIso
    // missed the `cycle-{mondayIso}` store keys and whose onPick
    // round-tripped back to the current week.
    const m = addDays(anchorMonday, i * 7);
    const startIso = toIsoDate(m);
    const endIso = toIsoDate(addDays(m, 6));
    const stored = cycles?.[`cycle-${startIso}`];
    entries.push({
      monday: m,
      startIso,
      endIso,
      cycleLabel: cycleLabel(m, locale),
      rangeLabel: cycleRangeLabel(m, locale),
      isCurrent: startIso === todayMondayIso,
      ...(stored?.label && { customLabel: stored.label }),
      ...(stored && { storedCycleId: stored.id }),
    });
  }

  // Group by (year, month) of the Monday (startDate's month per §9.7).
  const groups: CycleMonthGroup[] = [];
  for (const e of entries) {
    const year = e.monday.getFullYear();
    const month = e.monday.getMonth() + 1;
    const last = groups[groups.length - 1];
    if (last && last.year === year && last.month === month) {
      last.entries.push(e);
    } else {
      groups.push({
        year,
        month,
        label: formatDate(e.monday, { year: 'numeric', month: 'long' }, locale),
        entries: [e],
      });
    }
  }
  return groups;
}
