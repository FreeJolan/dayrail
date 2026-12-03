// Departure gate modal (ERD §7.10.3 · v0.12 P6).
//
// Mounts when `syncStore.showDepartureGate === true`. Opened by the
// "安全退出" affordance in Settings → 同步. The user-facing promise:
// before you close DayRail, this modal makes sure your recent edits
// are on Drive — or tells you exactly what didn't make it.
//
// Four states:
//
//   - 'checking'  : transient · pending == 0 means we're already
//                   caught up · jumps straight to 'done'
//   - 'syncing'   : push in flight · progress hint
//   - 'done'      : ✓ "你的改动都已经传上去 · 现在可以关了"
//   - 'failed'    : ⚠ "N 个改动没传上去 · 网络好像有点问题" with
//                   [再试一次] / [先这样，下次开机继续传]
//
// "先这样" writes a `pendingDeparture` marker to SyncMeta. The next
// launch's ReconcileBanner surfaces it before the user does any
// more editing.
//
// Note: this is a v0.12 P6 first version. The Tauri close-event
// interceptor (block CloseRequested → run gate → allow close) is
// deferred · the "安全退出" button gives users the explicit gate
// affordance without touching Rust. Browser tab-close / window-X
// writes the same pendingDeparture marker (syncController's teardown
// handler) — a push can't survive unload, so the next launch's
// recovery push does the actual upload. See PR description for the
// deferred follow-up.

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { syncStore, useSyncStatus } from '@/lib/sync/syncStore';
import {
  getDirtyCount,
  setPendingDeparture,
} from '@/lib/sync/identity';
import { runManualSync } from '@/lib/sync/syncController';

type GateState = 'checking' | 'syncing' | 'done' | 'failed';

export function DepartureGateModal() {
  const { showDepartureGate } = useSyncStatus();
  if (!showDepartureGate) return null;
  return <Panel />;
}

function Panel() {
  const { t } = useTranslation('sync');
  const [state, setState] = useState<GateState>('checking');
  const [pendingAtStart, setPendingAtStart] = useState(0);

  useEffect(() => {
    const initial = getDirtyCount();
    setPendingAtStart(initial);
    if (initial === 0) {
      setState('done');
      return;
    }
    setState('syncing');
    void (async () => {
      try {
        const outcome = await runManualSync();
        if (outcome.kind === 'offline') {
          setState('failed');
          return;
        }
        // 'pushed' / 'pulled' / 'noop' all mean we're caught up to
        // remote · safe to leave.
        setState('done');
      } catch {
        setState('failed');
      }
    })();
  }, []);

  const onClose = () => {
    syncStore.setShowDepartureGate(false);
  };

  const onRetry = async () => {
    setState('syncing');
    try {
      const outcome = await runManualSync();
      setState(outcome.kind === 'offline' ? 'failed' : 'done');
    } catch {
      setState('failed');
    }
  };

  const onLeaveAnyway = () => {
    setPendingDeparture({
      count: getDirtyCount(),
      at: new Date().toISOString(),
    });
    syncStore.setShowDepartureGate(false);
  };

  return (
    <div
      role="dialog"
      aria-modal
      className="fixed inset-0 z-[230] flex items-center justify-center bg-ink-primary/40 px-6 backdrop-blur-sm"
    >
      <div className="w-full max-w-md rounded-md bg-surface-0 shadow-xl">
        <div className="flex flex-col gap-4 px-5 py-5">
          <div className="flex flex-col gap-2">
            <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
              {t('departure.overline')}
            </span>
            <p className="text-base text-ink-primary">{copyHeadline(state, t)}</p>
            <p className="text-xs leading-relaxed text-ink-secondary">
              {copyBody(state, pendingAtStart, getDirtyCount(), t)}
            </p>
          </div>

          <div className="flex flex-col gap-2">
            {state === 'failed' ? (
              <>
                <button
                  type="button"
                  onClick={() => void onRetry()}
                  className="rounded-md bg-cta px-3 py-2 text-sm font-medium text-cta-ink transition hover:bg-cta-hover"
                >
                  {t('tryAgain')}
                </button>
                <button
                  type="button"
                  onClick={onLeaveAnyway}
                  className="rounded-md bg-surface-2 px-3 py-2 text-sm text-ink-primary transition hover:bg-surface-3"
                >
                  {t('departure.leaveAnyway')}
                </button>
              </>
            ) : null}
            {state === 'done' ? (
              <button
                type="button"
                onClick={onClose}
                className="rounded-md bg-cta px-3 py-2 text-sm font-medium text-cta-ink transition hover:bg-cta-hover"
              >
                {t('departure.done')}
              </button>
            ) : null}
            {state === 'checking' || state === 'syncing' ? (
              <button
                type="button"
                disabled
                className="rounded-md bg-surface-2 px-3 py-2 text-sm text-ink-tertiary"
              >
                {state === 'syncing' ? t('departure.uploading') : t('departure.checking')}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function copyHeadline(state: GateState, t: TFunction<'sync'>): string {
  switch (state) {
    case 'checking':
      return t('departure.headline.checking');
    case 'syncing':
      return t('departure.headline.syncing');
    case 'done':
      return t('departure.headline.done');
    case 'failed':
      return t('departure.headline.failed');
  }
}

function copyBody(
  state: GateState,
  startCount: number,
  currentCount: number,
  t: TFunction<'sync'>,
): string {
  switch (state) {
    case 'checking':
      return t('departure.body.checking');
    case 'syncing':
      return t('departure.body.syncing', { count: startCount });
    case 'done':
      return startCount === 0
        ? t('departure.body.doneNoChanges')
        : t('departure.body.done');
    case 'failed':
      return t('departure.body.failed', { count: currentCount });
  }
}
