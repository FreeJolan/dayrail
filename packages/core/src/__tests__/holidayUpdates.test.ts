import { afterEach, describe, expect, it, vi } from 'vitest';
import raw from '../../../../apps/web/src/data/holidays/zh-CN.json';
import { createHolidayUpdates, HOLIDAY_URL, parseHolidayUpdate } from '../holidayUpdates';
import type { HolidayDataset } from '../types';

const bundled = raw as HolidayDataset;
const nextYear = Number(bundled.events.at(-1)!.date.slice(0, 4)) + 1;
const newYear = {
  ...bundled,
  events: [...bundled.events, ...bundled.events
    .filter(e => e.date.startsWith('2027-'))
    .map(e => ({ ...e, date: String(nextYear) + e.date.slice(4) }))],
};
function setup() {
  const items = new Map<string, string>();
  const storage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => { items.set(key, value); },
    removeItem: (key: string) => { items.delete(key); },
  };
  const apply = vi.fn();
  const request = vi.fn<typeof fetch>(async () => Response.json(newYear));
  const start = (build = 'v1') => createHolidayUpdates(bundled, build, apply, storage, request);
  return { apply, request, start, updates: start() };
}

afterEach(() => vi.useRealTimers());

describe('published holiday data', () => {
  it('accepts the actual bundle, including days shared by multiple holidays', () => {
    expect(parseHolidayUpdate(bundled, bundled)).toEqual(bundled);
  });

  it('rejects a missing year, bad region, invalid dates, duplicates and conflicts', () => {
    const first = bundled.events[0]!;
    for (const data of [
      { ...bundled, regionCode: 'other' },
      { ...bundled, events: bundled.events.filter(e => !e.date.startsWith('2027-')) },
      { ...bundled, events: bundled.events.filter(e => e.date !== '2027-01-01') },
      { ...bundled, events: [...bundled.events, { ...first, date: '2027-02-30' }] },
      { ...bundled, events: [...bundled.events, first] },
      { ...bundled, events: [...bundled.events, { ...first, kind: 'makeup-workday' }] },
    ]) expect(() => parseHolidayUpdate(data, bundled)).toThrow();
  });

  it('allows manual updates when automatic checks are off and retains a same-build cache', async () => {
    const { updates, request, apply, start } = setup();
    updates.setAuto(false);
    updates.setRegionEnabled(true);
    await updates.check();
    expect(request).not.toHaveBeenCalled();
    await updates.check(true);
    expect(apply).toHaveBeenCalledWith(newYear);
    expect(request).toHaveBeenCalledWith(HOLIDAY_URL, expect.objectContaining({
      credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
    }));
    expect(start().snapshot()).toMatchObject({ auto: false, dataset: newYear });
    expect(start('v2').snapshot().dataset).toBe(bundled);
  });

  it('deduplicates checks and avoids needless schedule changes', async () => {
    const { updates, request, apply } = setup();
    await updates.check();
    expect(request).not.toHaveBeenCalled();
    updates.setRegionEnabled(true);
    await updates.check(true);
    await vi.waitFor(() => expect(updates.snapshot().checking).toBe(false));
    await updates.check();
    expect(request).toHaveBeenCalledTimes(1);
    await updates.check(true);
    expect(request).toHaveBeenCalledTimes(2);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(updates.snapshot().result).toBe('current');
  });

  it('falls back silently and invalidates cached data on network, HTTP and parsing errors', async () => {
    for (const failure of [
      async () => { throw new Error('offline'); },
      async () => new Response(null, { status: 503 }),
      async () => new Response('not JSON'),
      async () => Response.json({ ...bundled, events: [] }),
    ]) {
      const { updates, request, apply, start } = setup();
      await updates.check(true);
      request.mockImplementationOnce(failure);
      await updates.check(true);
      expect(apply).toHaveBeenLastCalledWith(bundled);
      expect(updates.snapshot()).toMatchObject({ result: 'fallback', checking: false });
      expect(start().snapshot().dataset).toBe(bundled);
    }
  });

  it('rechecks daily only for enabled devices and retries failed checks after an hour', async () => {
    vi.useFakeTimers();
    const { updates, request } = setup();
    updates.setRegionEnabled(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(request).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(86_399_999);
    await updates.check();
    expect(request).toHaveBeenCalledTimes(1);
    request.mockRejectedValueOnce(new Error('offline'));
    await vi.advanceTimersByTimeAsync(1);
    await updates.check();
    expect(updates.snapshot().dataset).toBe(bundled);
    await updates.check();
    expect(request).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3_600_000);
    await updates.check();
    expect(request).toHaveBeenCalledTimes(3);
    updates.setRegionEnabled(false);
    await vi.advanceTimersByTimeAsync(86_400_000);
    await updates.check();
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('cancels an in-flight automatic response on opt-out', async () => {
    const { updates, request, apply } = setup();
    updates.setRegionEnabled(true);
    updates.setAuto(false);
    expect(request.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(apply).not.toHaveBeenCalled();
    expect(updates.snapshot()).toMatchObject({ auto: false, checking: false, dataset: bundled });
  });

  it('bounds the wait for a stalled fetch and lets the user retry', async () => {
    vi.useFakeTimers();
    const { updates, request } = setup();
    request.mockImplementationOnce((_, options) => new Promise((_, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new Error('timeout')));
    }));
    updates.setRegionEnabled(true);
    await vi.advanceTimersByTimeAsync(8100);
    expect(updates.snapshot()).toMatchObject({ checking: false, result: 'fallback', dataset: bundled });
    await updates.check(true);
    expect(updates.snapshot().dataset).toEqual(newYear);
  });
});
