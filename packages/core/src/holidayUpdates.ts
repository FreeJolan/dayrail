import { z } from 'zod';
import type { HolidayDataset } from './types';

// Read only DayRail's published file. No client-side upstream transformations.
export const HOLIDAY_URL =
  'https://raw.githubusercontent.com/FreeJolan/dayrail/main/apps/web/src/data/holidays/zh-CN.json';

const label = z.object({
  'zh-CN': z.string().trim().min(1).max(100),
  en: z.string().trim().min(1).max(100),
});
const schema = z.object({
  regionCode: z.literal('zh-CN'),
  displayName: label,
  events: z.array(z.object({
    date: z.iso.date(),
    label,
    kind: z.enum(['holiday', 'makeup-workday', 'observance']),
  })).min(1).max(3000),
});

/** Reject partial years and stale responses. Two holidays may share a date. */
export function parseHolidayUpdate(raw: unknown, bundled: HolidayDataset): HolidayDataset {
  const data = schema.parse(raw);
  const years = new Set(bundled.events.map(e => e.date.slice(0, 4)));
  const seen = new Set<string>();
  const off = new Set<string>();
  const work = new Set<string>();
  for (const event of data.events) {
    years.add(event.date.slice(0, 4));
    const key = [event.date, event.kind, event.label.en].join('|');
    if (seen.has(key)) throw new Error('Duplicate event');
    seen.add(key);
    if (event.kind === 'holiday') off.add(event.date);
    if (event.kind === 'makeup-workday') work.add(event.date);
    if (off.has(event.date) && work.has(event.date)) throw new Error('Conflicting day');
  }
  for (const year of years) {
    const rows = data.events.filter(e => e.date.startsWith(year));
    if (rows.filter(e => e.kind === 'holiday').length < 20 ||
        !off.has(year + '-01-01') || !off.has(year + '-10-01') ||
        new Set(rows.filter(e => e.kind === 'holiday').map(e => e.label.en)).size < 7 ||
        !rows.some(e => e.kind === 'makeup-workday') ||
        rows.filter(e => e.kind === 'observance').length < 8) {
      throw new Error('Incomplete calendar year');
    }
  }
  return data;
}

const AUTO_KEY = 'dayrail:holidays:auto';
const CACHE_KEY = 'dayrail:holidays:cache';
const DAY = 86_400_000;

export interface HolidayUpdateState {
  auto: boolean;
  checking: boolean;
  checkedAt: number | null;
  result: 'bundled' | 'updated' | 'current' | 'fallback';
  dataset: HolidayDataset;
}

export function createHolidayUpdates(
  bundled: HolidayDataset,
  build: string,
  apply: (dataset: HolidayDataset) => void,
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined,
  request: typeof fetch = fetch,
) {
  let state: HolidayUpdateState = {
    auto: true, checking: false, checkedAt: null, result: 'bundled', dataset: bundled,
  };
  try {
    state.auto = storage?.getItem(AUTO_KEY) !== 'off';
    const saved = JSON.parse(storage?.getItem(CACHE_KEY) ?? 'null');
    if (saved?.build === build && Number.isFinite(saved.checkedAt) && saved.checkedAt <= Date.now()) {
      state.dataset = parseHolidayUpdate(saved.dataset, bundled);
      state.checkedAt = saved.checkedAt;
      state.result = 'current';
    }
  } catch { /* The built-in calendar is always available. */ }

  const listeners = new Set<() => void>();
  const publish = (patch: Partial<HolidayUpdateState>) => {
    const previous = state.dataset;
    state = { ...state, ...patch };
    if (previous !== state.dataset) apply(state.dataset);
    for (const listener of listeners) listener();
  };

  let pending: AbortController | undefined;
  let automatic = false;
  let enabled = false;
  let retryAfter = 0;
  function cancelAutomatic() {
    if (pending && automatic) {
      pending.abort();
      pending = undefined;
      publish({ checking: false });
    }
  }

  async function check(manual = false) {
    if (pending) return;
    if (!manual && (!enabled || !state.auto || Date.now() < retryAfter ||
        (state.checkedAt !== null && Date.now() - state.checkedAt < DAY))) return;
    const controller = new AbortController();
    pending = controller;
    automatic = !manual;
    publish({ checking: true });
    const timer = setTimeout(() => controller.abort(), 8000);
    let dataset: HolidayDataset;
    try {
      const response = await request(HOLIDAY_URL, {
        signal: controller.signal, credentials: 'omit', cache: 'no-store',
        referrerPolicy: 'no-referrer', redirect: 'error',
      });
      if (!response.ok || Number(response.headers.get('content-length')) > 1_000_000) {
        throw new Error('Holiday download failed');
      }
      const text = await response.text();
      if (text.length > 1_000_000 || controller.signal.aborted) throw new Error('Invalid response');
      dataset = parseHolidayUpdate(JSON.parse(text), bundled);
    } catch {
      if (pending !== controller) return;
      pending = undefined;
      retryAfter = Date.now() + 3_600_000;
      try { storage?.removeItem(CACHE_KEY); } catch { /* Device storage unavailable. */ }
      publish({ checking: false, dataset: bundled, checkedAt: null, result: 'fallback' });
      return;
    } finally {
      clearTimeout(timer);
    }
    if (pending !== controller) return;
    pending = undefined;
    retryAfter = 0;
    const checkedAt = Date.now();
    const changed = JSON.stringify(dataset) !== JSON.stringify(state.dataset);
    try {
      storage?.setItem(CACHE_KEY, JSON.stringify({ build, dataset, checkedAt }));
    } catch { /* A successful download still applies in memory. */ }
    publish({
      checking: false, checkedAt, result: changed ? 'updated' : 'current',
      dataset: changed ? dataset : state.dataset,
    });
  }

  return {
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    check,
    setAuto(auto: boolean) {
      try { storage?.setItem(AUTO_KEY, auto ? 'on' : 'off'); } catch { /* Session only. */ }
      publish({ auto });
      if (auto) void check();
      else cancelAutomatic();
    },
    setRegionEnabled(next: boolean) {
      enabled = next;
      if (enabled) void check();
      else cancelAutomatic();
    },
  };
}
