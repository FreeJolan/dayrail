// Words for the duration buckets core computes (`elapsedSince` /
// `failureDuration` in packages/core/src/syncStatus.ts).

import { elapsedSince, failureDuration } from '@dayrail/core';
import { formatRelativeTime } from './format';
import i18n from './index';

/** "just now" / "3 minutes ago" / "2 days ago". */
export function formatAgo(fromIso: string, nowMs: number = Date.now()): string {
  const b = elapsedSince(fromIso, nowMs);
  if (!b) return i18n.t('common:time.unknown');
  if (b.unit === 'justNow' || b.unit === 'never') return i18n.t('common:time.justNow');
  return formatRelativeTime(-b.value, b.unit);
}

/** Warn-state copy for a failing push: "Couldn't upload for 3 hours". */
export function formatPushFailingFor(durationMs: number): string {
  const b = failureDuration(durationMs);
  switch (b.unit) {
    case 'never':
    case 'justNow':
      return i18n.t('common:sync.pushFailing.never');
    case 'day':
      return i18n.t('common:sync.pushFailing.days', { count: b.value });
    case 'hour':
      return i18n.t('common:sync.pushFailing.hours', { count: b.value });
    case 'minute':
      return i18n.t('common:sync.pushFailing.minutes', { count: b.value });
  }
}

/** Warn-state copy for failing pulls: "Couldn't reach the cloud for 2 hours". */
export function formatPullFailingFor(durationMs: number): string {
  const b = failureDuration(durationMs);
  switch (b.unit) {
    case 'never':
    case 'justNow':
      return i18n.t('common:sync.pullFailing.never');
    case 'day':
      return i18n.t('common:sync.pullFailing.days', { count: b.value });
    case 'hour':
      return i18n.t('common:sync.pullFailing.hours', { count: b.value });
    case 'minute':
      return i18n.t('common:sync.pullFailing.minutes', { count: b.value });
  }
}
