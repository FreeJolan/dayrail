// Boot-time reconcile banner (ERD §7.10.4 · v0.12 P4).
//
// Mounts when syncStore.bootReconcile carries a result that warrants
// a banner. Three states:
//
//   ✓ healthy     — all peers caught up · fades after 5s · informational
//   ⚠ peer-stale  — some peer was active but didn't push recently · persists
//                   until user dismisses · gives the user a heads-up that
//                   what they see here might not be the latest version
//   ✕ offline     — could not reach Drive at boot · persists until dismiss
//
// `no-peers` (single-device case · no other heartbeats in appdata)
// suppresses the banner entirely · no noise for backup-mode users.

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { type PeerSummary } from '@dayrail/core';
import { formatAgo } from '@/i18n/durations';
import { syncStore, useSyncStatus } from '@/lib/sync/syncStore';
import { getLastSuccessAt } from '@/lib/sync/identity';

const HEALTHY_FADE_MS = 5 * 1000;

export function ReconcileBanner() {
  const { t } = useTranslation('sync');
  const { bootReconcile } = useSyncStatus();
  const [dismissed, setDismissed] = useState(false);
  const [hidden, setHidden] = useState(false);

  // Auto-fade for healthy state after 5s. Reset whenever the
  // result instance changes (e.g. user retried reconcile).
  useEffect(() => {
    setDismissed(false);
    setHidden(false);
    if (bootReconcile?.kind === 'healthy') {
      const id = setTimeout(() => setHidden(true), HEALTHY_FADE_MS);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [bootReconcile]);

  if (!bootReconcile) return null;
  if (bootReconcile.kind === 'no-peers') return null;
  if (dismissed) return null;
  if (hidden) return null;

  const onDismiss = () => setDismissed(true);

  if (bootReconcile.kind === 'healthy') {
    const onlyPeer =
      bootReconcile.peers.length === 1 ? bootReconcile.peers[0] : null;
    return (
      <BannerShell tone="ok" onDismiss={onDismiss}>
        <span aria-hidden>✓</span>
        <span>
          {onlyPeer
            ? t('reconcile.healthyOne', {
                device: onlyPeer.deviceName,
                ago: formatAgo(onlyPeer.lastPushedAt, Date.now()),
              })
            : t('reconcile.healthyMany', { count: bootReconcile.peers.length })}
        </span>
      </BannerShell>
    );
  }

  if (bootReconcile.kind === 'peer-stale') {
    const first = bootReconcile.stalePeers[0];
    // Defensive null check · `peer-stale` is only returned when
    // stalePeers.length > 0 (see classifyReconcile), so this is
    // logically unreachable but makes TS happy.
    if (!first) return null;
    return (
      <BannerShell tone="warn" onDismiss={onDismiss}>
        <span aria-hidden>⚠</span>
        <span>
          {peerStaleCopy(first, bootReconcile.stalePeers.length, t)}
        </span>
      </BannerShell>
    );
  }

  // offline
  const lastPush = getLastSuccessAt('push');
  return (
    <BannerShell tone="warn" onDismiss={onDismiss}>
      <span aria-hidden>✕</span>
      <span>
        {lastPush
          ? t('reconcile.offlineWithLast', { ago: formatAgo(lastPush, Date.now()) })
          : t('reconcile.offline')}
      </span>
    </BannerShell>
  );
}

function peerStaleCopy(
  peer: PeerSummary,
  totalStale: number,
  t: TFunction<'sync'>,
): string {
  if (totalStale === 1) {
    return t('reconcile.peerStaleOne', {
      device: peer.deviceName,
      activityAgo: formatAgo(peer.lastActivityAt, Date.now()),
      pushAgo: formatAgo(peer.lastPushedAt, Date.now()),
    });
  }
  return t('reconcile.peerStaleMany', { count: totalStale });
}

function BannerShell({
  tone,
  onDismiss,
  children,
}: {
  tone: 'ok' | 'warn';
  onDismiss: () => void;
  children: React.ReactNode;
}) {
  const { t } = useTranslation('sync');
  return (
    <div
      role="status"
      aria-live="polite"
      className={
        'flex items-center gap-3 border-b border-surface-3 px-4 py-2 text-xs text-ink-primary ' +
        (tone === 'ok' ? 'bg-surface-1' : 'bg-surface-2')
      }
    >
      <span
        aria-hidden
        className={tone === 'ok' ? 'text-ink-secondary' : 'text-warn'}
      ></span>
      <div className="flex flex-1 items-center gap-2">{children}</div>
      <button
        type="button"
        onClick={onDismiss}
        className="rounded-md px-2.5 py-1 text-2xs text-ink-tertiary transition hover:text-ink-secondary"
      >
        {t('reconcile.dismiss')}
      </button>
    </div>
  );
}
