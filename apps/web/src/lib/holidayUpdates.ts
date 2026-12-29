import { useSyncExternalStore } from 'react';
import {
  createHolidayUpdates, materializeAutoTasksForToday,
  setHolidayDatasets, toIsoDate, useStore, type HolidayDataset,
} from '@dayrail/core';
import bundled from '../data/holidays/zh-CN.json';

function deviceStorage() {
  try { return window.localStorage; } catch { return undefined; }
}

export const holidayUpdates = createHolidayUpdates(
  bundled as HolidayDataset,
  typeof __APP_GIT_SHA__ === 'string' ? __APP_GIT_SHA__ : 'dev',
  (dataset) => {
    setHolidayDatasets([dataset]);
    void materializeAutoTasksForToday(toIsoDate()).catch((error) => {
      console.warn('[holidays] Could not refresh today’s habits', error);
    });
  },
  deviceStorage(),
);

export function useHolidayDataset() {
  return useSyncExternalStore(holidayUpdates.subscribe, () => holidayUpdates.snapshot().dataset);
}

export function startHolidayChecks() {
  const enabled = () => useStore.getState().userProfile?.enabledHolidayRegions?.includes('zh-CN') ?? false;
  let active = enabled();
  holidayUpdates.setRegionEnabled(active);
  const unsubscribe = useStore.subscribe(() => {
    const next = enabled();
    if (next === active) return;
    active = next;
    holidayUpdates.setRegionEnabled(next);
  });
  const tick = () => { void holidayUpdates.check(); };
  const timer = window.setInterval(tick, 3_600_000);
  window.addEventListener('focus', tick);
  window.addEventListener('online', tick);
  if (import.meta.hot) import.meta.hot.dispose(() => {
    unsubscribe();
    window.clearInterval(timer);
    window.removeEventListener('focus', tick);
    window.removeEventListener('online', tick);
  });
}
