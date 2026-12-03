// Tests for the sync status helpers (packages/core/src/syncStatus.ts ·
// ERD §7.10.5 · two-axis model since v0.12.7).

import { describe, expect, it } from 'vitest';
import {
  classifySyncStatus,
  elapsedSince,
  failureDuration,
  PENDING_PILE_THRESHOLD,
  type SyncStatusInputs,
} from '../syncStatus';

const NOW = Date.parse('2026-05-18T12:00:00.000Z');

function iso(offsetMs: number): string {
  return new Date(NOW + offsetMs).toISOString();
}

// Default = healthy/synced baseline: nothing pending, recent push +
// pull, no errors, round-trip confirmed this session.
function inputs(over: Partial<SyncStatusInputs> = {}): SyncStatusInputs {
  return {
    nowMs: NOW,
    pendingCount: 0,
    lastSuccessPushIso: iso(-5 * 60 * 1000),
    lastSuccessPullIso: iso(-2 * 60 * 1000),
    pushErroring: false,
    pushFailingSinceIso: null,
    pullErroring: false,
    sessionRoundTripDone: true,
    ...over,
  };
}

describe('elapsedSince', () => {
  it('is justNow for sub-minute deltas', () => {
    expect(elapsedSince(iso(-30 * 1000), NOW)).toEqual({ unit: 'justNow' });
    expect(elapsedSince(iso(0), NOW)).toEqual({ unit: 'justNow' });
  });

  it('counts whole minutes below an hour', () => {
    expect(elapsedSince(iso(-3 * 60 * 1000), NOW)).toEqual({ unit: 'minute', value: 3 });
    expect(elapsedSince(iso(-59 * 60 * 1000), NOW)).toEqual({ unit: 'minute', value: 59 });
  });

  it('counts whole hours below a day', () => {
    expect(elapsedSince(iso(-2 * 60 * 60 * 1000), NOW)).toEqual({ unit: 'hour', value: 2 });
    expect(elapsedSince(iso(-23 * 60 * 60 * 1000), NOW)).toEqual({ unit: 'hour', value: 23 });
  });

  it('counts whole days beyond that', () => {
    expect(elapsedSince(iso(-2 * 24 * 60 * 60 * 1000), NOW)).toEqual({ unit: 'day', value: 2 });
    expect(elapsedSince(iso(-30 * 24 * 60 * 60 * 1000), NOW)).toEqual({ unit: 'day', value: 30 });
  });

  it('treats future timestamps as justNow (clamped to 0)', () => {
    expect(elapsedSince(iso(60 * 1000), NOW)).toEqual({ unit: 'justNow' });
  });

  it('returns null for unparseable input', () => {
    expect(elapsedSince('not-an-iso', NOW)).toBeNull();
  });
});

describe('failureDuration (warn state)', () => {
  it('counts hours below a day', () => {
    expect(failureDuration(3 * 60 * 60 * 1000)).toEqual({ unit: 'hour', value: 3 });
  });

  it('counts whole days beyond that', () => {
    expect(failureDuration(3 * 24 * 60 * 60 * 1000 + 17 * 60 * 60 * 1000)).toEqual({
      unit: 'day',
      value: 3,
    });
  });

  it('falls back to minute precision below the hour boundary', () => {
    expect(failureDuration(45 * 60 * 1000)).toEqual({ unit: 'minute', value: 45 });
  });

  it('clamps negative durations', () => {
    expect(failureDuration(-5000)).toEqual({ unit: 'minute', value: 0 });
  });

  // The never-pushed classification carries durationMs = Infinity; the
  // UI surfaces (SyncStatusBanner / SideNav hover) pass it straight in.
  // Without a guard the copy read "Infinity days".
  it('maps the never-pushed Infinity duration to never', () => {
    expect(failureDuration(Number.POSITIVE_INFINITY)).toEqual({ unit: 'never' });
    expect(failureDuration(Number.NaN)).toEqual({ unit: 'never' });
  });
});

describe('classifySyncStatus · #7 synced', () => {
  it('synced when nothing pending + round-trip done + pull not erroring', () => {
    expect(classifySyncStatus(inputs())).toEqual({
      kind: 'synced',
      lastSuccessPullIso: iso(-2 * 60 * 1000),
    });
  });

  // The core regression: an idle-but-consistent device whose last PUSH
  // is ancient (no changes → nothing to push) must NOT false-alarm. The
  // old model returned long-failure ("同步断开") here.
  it('synced even when last push is 5 days ago (idle, nothing to push)', () => {
    const res = classifySyncStatus(
      inputs({ lastSuccessPushIso: iso(-5 * 24 * 60 * 60 * 1000) }),
    );
    expect(res.kind).toBe('synced');
  });

  it('synced even when this device never pushed (pull-only, 0 pending)', () => {
    const res = classifySyncStatus(
      inputs({ lastSuccessPushIso: null, pendingCount: 0 }),
    );
    expect(res.kind).toBe('synced');
  });
});

describe('classifySyncStatus · #8 checking', () => {
  it('checking when round-trip not yet confirmed this session', () => {
    expect(classifySyncStatus(inputs({ sessionRoundTripDone: false }))).toEqual({
      kind: 'checking',
    });
  });

  it('checking on a recent pull blip (erroring but within freshness window)', () => {
    // pull erroring, but last successful pull was 2 min ago (< 10 min) →
    // not yet "can't reach cloud"; with 0 pending → checking, not synced.
    const res = classifySyncStatus(
      inputs({ pullErroring: true, lastSuccessPullIso: iso(-2 * 60 * 1000) }),
    );
    expect(res.kind).toBe('checking');
  });
});

describe('classifySyncStatus · #6 queued', () => {
  it('queued when pending > 0 and push not erroring', () => {
    expect(classifySyncStatus(inputs({ pendingCount: 3 }))).toEqual({
      kind: 'queued',
      count: 3,
    });
  });
});

describe('classifySyncStatus · #4 push-failure (data at risk)', () => {
  it('fires when pending > 0 AND push erroring · severity by failure-streak age', () => {
    const res = classifySyncStatus(
      inputs({
        pendingCount: 4,
        pushErroring: true,
        pushFailingSinceIso: iso(-3 * 60 * 60 * 1000),
        lastSuccessPushIso: iso(-9 * 24 * 60 * 60 * 1000),
      }),
    );
    expect(res).toEqual({
      kind: 'push-failure',
      severity: 'mild',
      count: 4,
      durationMs: 3 * 60 * 60 * 1000,
    });
  });

  it('distinct / heavy ladder by failure-streak age', () => {
    const distinct = classifySyncStatus(
      inputs({
        pendingCount: 1,
        pushErroring: true,
        pushFailingSinceIso: iso(-2 * 24 * 60 * 60 * 1000),
        lastSuccessPushIso: iso(-20 * 24 * 60 * 60 * 1000),
      }),
    );
    expect(distinct.kind === 'push-failure' && distinct.severity).toBe(
      'distinct',
    );
    const heavy = classifySyncStatus(
      inputs({
        pendingCount: 1,
        pushErroring: true,
        pushFailingSinceIso: iso(-5 * 24 * 60 * 60 * 1000),
        lastSuccessPushIso: iso(-20 * 24 * 60 * 60 * 1000),
      }),
    );
    expect(heavy.kind === 'push-failure' && heavy.severity).toBe('heavy');
  });

  // The regression this basis switch fixes: push only runs when there
  // are changes, so "time since last successful push" is idle time +
  // failure time. An idle-for-3-days device whose first push then hits
  // a transient blip must classify as a seconds-old mild failure, not
  // a 3-day heavy one.
  it('does NOT count idle time: 3-day-idle device + fresh failure = mild, seconds-old', () => {
    const res = classifySyncStatus(
      inputs({
        pendingCount: 1,
        pushErroring: true,
        pushFailingSinceIso: iso(-10 * 1000), // failing for 10s
        lastSuccessPushIso: iso(-3 * 24 * 60 * 60 * 1000), // idle 3 days
      }),
    );
    expect(res).toEqual({
      kind: 'push-failure',
      severity: 'mild',
      count: 1,
      durationMs: 10 * 1000,
    });
  });

  it('falls back to duration 0 (mild) when the streak start is unknown', () => {
    const res = classifySyncStatus(
      inputs({
        pendingCount: 2,
        pushErroring: true,
        pushFailingSinceIso: null,
        lastSuccessPushIso: iso(-5 * 24 * 60 * 60 * 1000),
      }),
    );
    expect(res).toEqual({
      kind: 'push-failure',
      severity: 'mild',
      count: 2,
      durationMs: 0,
    });
  });

  it('does NOT fire when pending > 0 but push not erroring (→ queued)', () => {
    const res = classifySyncStatus(
      inputs({ pendingCount: 4, pushErroring: false }),
    );
    expect(res.kind).toBe('queued');
  });

  it('heavy when never-pushed + a pile of pending writes', () => {
    const res = classifySyncStatus(
      inputs({
        lastSuccessPushIso: null,
        pendingCount: PENDING_PILE_THRESHOLD + 30,
      }),
    );
    expect(res).toEqual({
      kind: 'push-failure',
      severity: 'heavy',
      count: PENDING_PILE_THRESHOLD + 30,
      durationMs: Number.POSITIVE_INFINITY,
    });
  });
});

describe("classifySyncStatus · #5 pull-failure (can't reach cloud)", () => {
  it('fires when pull erroring AND stale past the freshness window', () => {
    const res = classifySyncStatus(
      inputs({
        pullErroring: true,
        lastSuccessPullIso: iso(-2 * 60 * 60 * 1000), // 2h ago > 10min window
      }),
    );
    expect(res.kind).toBe('pull-failure');
    if (res.kind === 'pull-failure') expect(res.severity).toBe('mild');
  });

  it('does NOT fire within the freshness window (transient blip)', () => {
    const res = classifySyncStatus(
      inputs({ pullErroring: true, lastSuccessPullIso: iso(-3 * 60 * 1000) }),
    );
    expect(res.kind).not.toBe('pull-failure');
  });

  it('push-failure takes priority over pull-failure (data at risk first)', () => {
    const res = classifySyncStatus(
      inputs({
        pendingCount: 2,
        pushErroring: true,
        pullErroring: true,
        lastSuccessPullIso: iso(-2 * 60 * 60 * 1000),
      }),
    );
    expect(res.kind).toBe('push-failure');
  });
});
