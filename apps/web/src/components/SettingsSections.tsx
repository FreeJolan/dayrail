import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { holidayUpdates } from '@/lib/holidayUpdates';
import { Trans, useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { clsx } from 'clsx';
import {
  Archive,
  ArrowUp,
  Cloud,
  CloudOff,
  ExternalLink,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  KeyValue,
  Row,
  Segmented,
  SettingsSectionShell,
  TextField,
  Toggle,
} from './SettingsPrimitives';
import { resetLocalData } from '@/lib/resetLocalData';
import { exportLocalData } from '@/lib/exportData';
import { importLocalData, importLocalDataFromBytes } from '@/lib/importData';
import type { BackupEntry } from '@/lib/sync/backupController';
import {
  getBackupDir,
  setBackupDir,
  subscribeBackupDir,
  getBackupMaxCount,
  setBackupMaxCount,
  subscribeBackupMaxCount,
  MIN_MAX_BACKUPS,
  MAX_MAX_BACKUPS,
} from '@/lib/backupPrefs';
import { useVersionUpdate } from '@/lib/swRegistration';
import { isTauriRuntime } from '@/lib/versionUpdateContext';
import { applyTheme, getThemePref, type ThemePref } from '@/lib/theme';
import { useUpgradeFlow } from '@/lib/useUpgradeFlow';
import {
  getUpgradePref,
  setUpgradePref,
  subscribeUpgradePref,
  type UpgradePref,
} from '@/lib/upgradePref';
import {
  connectDrive,
  disconnectDrive,
} from '@/lib/sync/driveAuth';
import {
  applyRemoteDryj,
  replaceLocalFromRemote,
  runForcePush,
  runManualSync,
  runReconcileAtBoot,
  verifyIdentityAfterConnect,
} from '@/lib/sync/syncController';
import {
  deleteHistoryEntry,
  deleteHeartbeat,
  downloadDryjById,
  getRemoteMeta,
  getRemoteSummary,
  listHeartbeats,
  listHistory,
  type DeviceHeartbeat,
  type HistoryEntry,
  type RemoteMeta,
} from '@/lib/sync/driveBackend';
import {
  clearLocalIsSamplesOnly,
  clearSyncProbeSuppressed,
  getBootSyncChoice,
  getDeviceId,
  getDeviceLabel,
  getDeviceLabelOverride,
  getDirtyCount,
  getLastPulledSnapshotId,
  isLocalSamplesOnly,
  recordExplicitDowngrade,
  setBootSyncChoice,
  setDeviceLabel,
  type BootSyncChoice,
} from '@/lib/sync/identity';
import { syncStore, useSyncStatus } from '@/lib/sync/syncStore';
import {
  applyImportedUpdate,
  classify,
  exportYDocAsUpdate,
  getHolidayDatasetDisplayName,
  getYDoc,
  listHolidayRegions,
  replaceFromRemote,
  resolveEnabledHolidayRegions,
  snapshotDiff,
  unionTopLevelKeys,
  useStore,
} from '@dayrail/core';
import * as Y from 'yjs';
import { decodeDryj } from '@dayrail/db/dryj';
import { exportDryjSnapshot } from '@/lib/exportData';
import {
  AiClientError,
  callChatCompletion,
  listModels,
} from '@dayrail/core';
import {
  getAiApiKey,
  setAiApiKey,
  subscribeAiApiKey,
} from '@/lib/aiApiKey';
import { ExternalAnchor } from './ExternalAnchor';
import { MarkdownField } from './MarkdownField';
import i18n, {
  currentLanguage,
  setAiLanguagePref,
  setUiLanguagePref,
  useAiLanguagePref,
  useIntlLocale,
  useUiLanguagePref,
} from '@/i18n';
import { formatDate } from '@/i18n/format';

// ============ Appearance ============

export function AppearanceSection() {
  const { t } = useTranslation('settings');
  const [theme, setThemeState] = useState<ThemePref>(() => getThemePref());
  const setTheme = (next: ThemePref) => {
    setThemeState(next);
    applyTheme(next);
  };
  const lang = useUiLanguagePref();
  const [timeFormat, setTimeFormat] = useState<'auto' | '24h' | 'ampm'>('auto');

  return (
    <SettingsSectionShell
      overline="Appearance"
      title={t('appearance.title')}
      description={t('appearance.description')}
    >
      <Row
        label={t('appearance.theme.label')}
        description={t('appearance.theme.description')}
        control={
          <Segmented
            value={theme}
            onChange={setTheme}
            options={[
              { key: 'system', label: t('appearance.followSystem') },
              { key: 'light', label: t('appearance.theme.light') },
              { key: 'dark', label: t('appearance.theme.dark') },
            ]}
          />
        }
      />
      <Row
        label={t('appearance.language.label')}
        description={t('appearance.language.description')}
        control={
          <Segmented
            value={lang}
            onChange={setUiLanguagePref}
            options={[
              { key: 'auto', label: t('appearance.followSystem') },
              // Language names stay in their own script in every UI
              // language, so someone who can't read the current UI can
              // still find theirs.
              { key: 'zh-CN', label: '简体中文' }, // i18n-ignore
              { key: 'en', label: 'English' },
            ]}
          />
        }
      />
      <Row
        label={t('appearance.timeFormat.label')}
        description={t('appearance.timeFormat.description')}
        control={
          <Segmented
            value={timeFormat}
            onChange={setTimeFormat}
            options={[
              { key: 'auto', label: t('appearance.timeFormat.locale') },
              { key: '24h', label: t('appearance.timeFormat.h24') },
              { key: 'ampm', label: 'AM/PM' },
            ]}
          />
        }
      />
      <HolidayRegionRow />
      <HolidayUpdateRow />
    </SettingsSectionShell>
  );
}

function HolidayUpdateRow() {
  const { t } = useTranslation('settings');
  const locale = useIntlLocale();
  const { auto, checking, result, checkedAt } = useSyncExternalStore(
    holidayUpdates.subscribe, holidayUpdates.snapshot,
  );
  const label = t('appearance.holidays.auto');
  const status = checkedAt === null
    ? t(result === 'fallback' ? 'appearance.holidays.fallback' : 'appearance.holidays.bundled')
    : t(result === 'updated' ? 'appearance.holidays.updated' : 'appearance.holidays.checked', {
        time: formatDate(checkedAt, { dateStyle: 'medium', timeStyle: 'short' }, locale),
      });
  return (
    <Row
      label={label}
      description={
        <>
          {t('appearance.holidays.frequency')}
          <span role="status" className="mt-1 block text-ink-secondary">
            {checking ? t('appearance.holidays.checking') : status}
          </span>
        </>
      }
      control={
        <div className="flex flex-col items-end gap-2">
          <Toggle label={label} checked={auto} onChange={holidayUpdates.setAuto} />
          <button
            type="button"
            disabled={checking}
            onClick={() => void holidayUpdates.check(true)}
            className="rounded-md bg-surface-2 px-2.5 py-1 text-xs text-ink-secondary transition hover:bg-surface-3 hover:text-ink-primary disabled:opacity-50"
          >
            {t('appearance.holidays.checkNow')}
          </button>
        </div>
      }
    />
  );
}

// ERD §14.2 — region multi-select that drives which bundled holiday
// datasets show up on Cycle View / Calendar / Today Track. Empty list
// means "no holidays rendered". The `userProfile.enabledHolidayRegions`
// field is part of the Y.Doc sync stream so a second device picks up
// the same selection automatically.
function HolidayRegionRow() {
  // Also re-renders the dataset display names on a language switch.
  const { t } = useTranslation('settings');
  const userProfile = useStore((s) => s.userProfile);
  const setEnabled = useStore((s) => s.setEnabledHolidayRegions);
  const enabled = resolveEnabledHolidayRegions(userProfile);
  const allRegions = listHolidayRegions();
  const toggle = (region: string) => {
    const next = enabled.includes(region)
      ? enabled.filter((r) => r !== region)
      : [...enabled, region];
    void setEnabled(next);
  };
  const matchSystem = () => {
    const sys = (() => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().locale;
      } catch {
        return 'en-US';
      }
    })();
    // Best-effort match: exact code first, then language-prefix.
    const exact = allRegions.find((r) => r === sys);
    if (exact) {
      void setEnabled([exact]);
      return;
    }
    const lang = sys.split('-')[0];
    const partial = allRegions.find((r) => r.startsWith(lang + '-'));
    if (partial) {
      void setEnabled([partial]);
    } else {
      window.alert(
        t('appearance.holidays.unknownRegion', {
          region: sys,
          options: allRegions.join(' · '),
        }),
      );
    }
  };
  return (
    <Row
      label={t('appearance.holidays.label')}
      description={t('appearance.holidays.description')}
      control={
        <div className="flex flex-col items-end gap-1.5">
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {allRegions.map((r) => {
              const checked = enabled.includes(r);
              const label =
                getHolidayDatasetDisplayName(r, currentLanguage()) ?? r;
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => toggle(r)}
                  className={clsx(
                    'inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition',
                    checked
                      ? 'bg-ink-primary text-surface-0 hover:bg-ink-primary/90'
                      : 'bg-surface-2 text-ink-secondary hover:bg-surface-3 hover:text-ink-primary',
                  )}
                >
                  <span
                    aria-hidden
                    className={clsx(
                      'h-1.5 w-1.5 rounded-full',
                      checked ? 'bg-surface-0' : 'bg-ink-tertiary/50',
                    )}
                  />
                  {label}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void setEnabled([])}
              disabled={enabled.length === 0}
              className="rounded-sm px-2 py-0.5 text-2xs text-ink-tertiary transition hover:bg-surface-2 hover:text-ink-primary disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-ink-tertiary"
            >
              {t('appearance.holidays.clearAll')}
            </button>
            <button
              type="button"
              onClick={matchSystem}
              className="rounded-sm px-2 py-0.5 text-2xs text-ink-tertiary transition hover:bg-surface-2 hover:text-ink-primary"
            >
              {t('appearance.holidays.matchSystem')}
            </button>
          </div>
        </div>
      }
    />
  );
}

// ============ Sync ============

// Settings → 同步 sub-tabs (ERD §5.9 · v0.12.x).
//
// SyncSection used to be a single tall page (~15 rows after v0.12)
// where sub-groups split only by a `hairline-t` divider + a small
// uppercase overline label. Hard to scan; requires scrolling to find
// anything. This refactor splits it into five tabs by user intent
// (what am I here to do), each tab a focused workspace.
//
// Tabs:
//   overview — status at a glance + 立即同步 + 安全退出 (+ dev demo)
//   connect  — first-time connect / device-level config (label, boot
//              choice, autostart, disconnect)
//   devices  — peer device list (ERD §7.10.1 P5 panel)
//   backup   — local .dryj snapshot in/out + Drive history
//   export   — human-readable export (md / csv / ical)
//
// Deep-link via `?tab=...` query param so banners / boot reconcile /
// etc. can drop the user on the right tab. Default 'overview'.
type SyncTabKey = 'overview' | 'connect' | 'devices' | 'backup' | 'export';

const SYNC_TAB_KEYS: SyncTabKey[] = [
  'overview',
  'connect',
  'devices',
  'backup',
  'export',
];

function isSyncTabKey(s: string | null): s is SyncTabKey {
  return s !== null && (SYNC_TAB_KEYS as string[]).includes(s);
}

export function SyncSection() {
  const { t } = useTranslation('settings');
  const status = useSyncStatus();
  const [params, setParams] = useSearchParams();
  const tabParam = params.get('tab');
  const tab: SyncTabKey = isSyncTabKey(tabParam) ? tabParam : 'overview';

  const setTab = useCallback(
    (next: SyncTabKey) => {
      const newParams = new URLSearchParams(params);
      if (next === 'overview') newParams.delete('tab');
      else newParams.set('tab', next);
      setParams(newParams, { replace: true });
    },
    [params, setParams],
  );

  return (
    <SettingsSectionShell
      overline="Sync"
      title={t('sync.title')}
      description={t('sync.description')}
    >
      <div className="pb-4">
        <Segmented
          value={tab}
          onChange={setTab}
          options={SYNC_TAB_KEYS.map((k) => ({
            key: k,
            label: t(`sync.tabs.${k}`),
          }))}
        />
      </div>

      {tab === 'overview' && <SyncOverviewTab connected={status.connected} />}
      {tab === 'connect' && <SyncConnectTab connected={status.connected} />}
      {tab === 'devices' && <SyncDevicesTab connected={status.connected} />}
      {tab === 'backup' && <SyncBackupTab connected={status.connected} />}
      {tab === 'export' && <SyncExportTab />}
    </SettingsSectionShell>
  );
}

function SyncOverviewTab({ connected }: { connected: boolean }) {
  const { t } = useTranslation('settings');
  return (
    <div className="flex flex-col">
      <SyncStatusCard connected={connected} />
      {connected ? (
        <div className="flex flex-col pt-4">
          <RemoteStatePanel />
          <SyncNowRow />
          <SafeQuitRow />
        </div>
      ) : (
        <p className="pt-4 text-xs leading-relaxed text-ink-tertiary">
          {t('sync.overview.notConnected')}
        </p>
      )}
      <ConflictDemoSection />
    </div>
  );
}

function SyncConnectTab({ connected }: { connected: boolean }) {
  if (!connected) {
    return (
      <div className="flex flex-col">
        <ConnectDrivePanel />
      </div>
    );
  }
  return (
    <div className="flex flex-col">
      <DeviceLabelRow />
      <ReconnectDriveRow />
      <BootSyncChoiceRow />
      <DisconnectRow />
    </div>
  );
}

function SyncDevicesTab({ connected }: { connected: boolean }) {
  const { t } = useTranslation('settings');
  if (!connected) {
    return (
      <p className="text-xs leading-relaxed text-ink-tertiary">
        {t('sync.devicesTab.notConnected')}
      </p>
    );
  }
  return <ConnectedDevicesPanel />;
}

function SyncBackupTab({ connected }: { connected: boolean }) {
  const { t } = useTranslation('settings');
  return (
    <div className="flex flex-col">
      <p className="pb-3 text-2xs leading-relaxed text-ink-tertiary">
        {t('sync.backupTab.intro')}
      </p>
      <DownloadSnapshotRow />
      <ImportSnapshotRow />
      {isTauriRuntime() && <BackupConfigRows />}
      {isTauriRuntime() && <AutoBackupListRow />}
      {connected && (
        <div className="hairline-t mt-6 flex flex-col pt-4">
          <span className="pb-2 font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            {t('sync.backupTab.driveHistory')}
          </span>
          <BackupHistoryRow />
        </div>
      )}
    </div>
  );
}

function SyncExportTab() {
  const { t } = useTranslation('settings');
  return (
    <div className="flex flex-col">
      <p className="pb-3 text-2xs leading-relaxed text-ink-tertiary">
        {t('sync.exportTab.intro')}
      </p>
      <ExportReflectionsRow />
      <ExportTasksRow />
      <ExportScheduleRow />
    </div>
  );
}

// Dev-only · "试看冲突 UI" entry. Unconditional on Drive connection
// (the demo button synthesizes fake data into syncStore directly —
// no Drive API touched). Gated on `import.meta.env.DEV` so vite
// tree-shakes it out of prod bundles.
function ConflictDemoSection() {
  if (!import.meta.env.DEV) return null;
  return (
    <div className="hairline-t mt-6 flex flex-col pt-4">
      <span className="pb-2 font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
        Dev tools
      </span>
      <ConflictDemoRow />
    </div>
  );
}

function ExportReflectionsRow() {
  const { t } = useTranslation('settings');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const onClick = async () => {
    setBusy(true);
    setErr(null);
    setHint(null);
    try {
      const { formatReflectionsAsMarkdown, snapshotState, saveTextToUserPath } =
        await import('@/lib/exportReadable');
      const content = formatReflectionsAsMarkdown(snapshotState());
      const today = new Date().toISOString().slice(0, 10);
      const ok = await saveTextToUserPath(
        content,
        `dayrail-reflections-${today}.md`,
        'Markdown',
        'md',
      );
      if (ok) setHint(t('sync.export.exported'));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Row
      label={t('sync.export.reflections.label')}
      description={t('sync.export.reflections.description')}
      control={
        <div className="flex flex-col items-end gap-1">
          <button
            type="button"
            onClick={() => void onClick()}
            disabled={busy}
            className="rounded-md bg-surface-1 px-3 py-1.5 text-xs font-medium text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary disabled:opacity-50"
          >
            {busy
              ? t('sync.export.generating')
              : t('sync.export.reflections.button')}
          </button>
          {hint && (
            <span className="font-mono text-2xs text-ink-tertiary">{hint}</span>
          )}
          {err && (
            <span className="font-mono text-2xs text-warn">{err}</span>
          )}
        </div>
      }
    />
  );
}

function ExportTasksRow() {
  const { t } = useTranslation('settings');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const onClick = async () => {
    setBusy(true);
    setErr(null);
    setHint(null);
    try {
      const { formatTasksAsCsv, snapshotState, saveTextToUserPath } =
        await import('@/lib/exportReadable');
      const content = formatTasksAsCsv(snapshotState());
      const today = new Date().toISOString().slice(0, 10);
      const ok = await saveTextToUserPath(
        content,
        `dayrail-tasks-${today}.csv`,
        'CSV',
        'csv',
      );
      if (ok) setHint(t('sync.export.exported'));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Row
      label={t('sync.export.tasks.label')}
      description={t('sync.export.tasks.description')}
      control={
        <div className="flex flex-col items-end gap-1">
          <button
            type="button"
            onClick={() => void onClick()}
            disabled={busy}
            className="rounded-md bg-surface-1 px-3 py-1.5 text-xs font-medium text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary disabled:opacity-50"
          >
            {busy
              ? t('sync.export.generating')
              : t('sync.export.tasks.button')}
          </button>
          {hint && (
            <span className="font-mono text-2xs text-ink-tertiary">{hint}</span>
          )}
          {err && (
            <span className="font-mono text-2xs text-warn">{err}</span>
          )}
        </div>
      }
    />
  );
}

function ExportScheduleRow() {
  const { t } = useTranslation('settings');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const onClick = async () => {
    setBusy(true);
    setErr(null);
    setHint(null);
    try {
      const { formatScheduleAsIcal, snapshotState, saveTextToUserPath } =
        await import('@/lib/exportReadable');
      const content = formatScheduleAsIcal(snapshotState());
      const today = new Date().toISOString().slice(0, 10);
      const ok = await saveTextToUserPath(
        content,
        `dayrail-schedule-${today}.ics`,
        'iCalendar',
        'ics',
      );
      if (ok) setHint(t('sync.export.exported'));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Row
      label={t('sync.export.schedule.label')}
      description={t('sync.export.schedule.description')}
      control={
        <div className="flex flex-col items-end gap-1">
          <button
            type="button"
            onClick={() => void onClick()}
            disabled={busy}
            className="rounded-md bg-surface-1 px-3 py-1.5 text-xs font-medium text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary disabled:opacity-50"
          >
            {busy
              ? t('sync.export.generating')
              : t('sync.export.schedule.button')}
          </button>
          {hint && (
            <span className="font-mono text-2xs text-ink-tertiary">{hint}</span>
          )}
          {err && (
            <span className="font-mono text-2xs text-warn">{err}</span>
          )}
        </div>
      }
    />
  );
}

function SyncStatusCard({ connected }: { connected: boolean }) {
  const { t } = useTranslation('settings');
  const status = useSyncStatus();
  const canReauthenticate =
    connected &&
    (status.phase.kind === 'offline' ||
      (status.phase.kind === 'error' &&
        status.phase.message.includes('NEEDS_RECONNECT')));
  const lastText = (() => {
    if (status.phase.kind === 'syncing') return t('sync.status.syncing');
    if (status.phase.kind === 'error')
      return t('sync.status.failed', { message: status.phase.message });
    if (status.phase.kind === 'offline') return status.phase.message;
    if (status.dirtyCount > 0)
      return t('sync.status.dirty', { count: status.dirtyCount });
    if (status.lastSync) {
      return t('sync.status.lastSync', {
        ago: fmtRelativeMs(Date.now() - status.lastSync.at),
        device: status.lastSync.label,
      });
    }
    if (connected) return t('sync.status.waitingFirst');
    return t('sync.status.localOnly');
  })();
  return (
    <div
      className={clsx(
        'flex items-center gap-4 rounded-md bg-surface-1 px-4 py-4',
        connected && 'bg-surface-2',
      )}
    >
      <span
        className={clsx(
          'flex h-9 w-9 shrink-0 items-center justify-center rounded-md',
          connected
            ? 'bg-ink-primary text-surface-0'
            : 'bg-surface-2 text-ink-tertiary',
        )}
      >
        {connected ? (
          <Cloud className="h-4 w-4" strokeWidth={1.6} />
        ) : (
          <CloudOff className="h-4 w-4" strokeWidth={1.6} />
        )}
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-medium text-ink-primary">
          {connected ? 'Google Drive · appdata' : t('sync.status.notConnected')}
        </span>
        <span className="text-xs text-ink-tertiary">{lastText}</span>
      </div>
      {canReauthenticate && <ReconnectDriveControl compact />}
    </div>
  );
}

type ConnectPhase =
  | { kind: 'idle' }
  | { kind: 'authorizing' }
  | { kind: 'probing' }
  | { kind: 'remote-exists'; remote: RemoteMeta }
  | { kind: 'pulling' }
  | { kind: 'pushing' }
  | { kind: 'pushing-initial' };

function ConnectDrivePanel() {
  const { t } = useTranslation('settings');
  const [phase, setPhase] = useState<ConnectPhase>({ kind: 'idle' });
  const [err, setErr] = useState<string | null>(null);

  const onConnect = async () => {
    setErr(null);
    setPhase({ kind: 'authorizing' });
    try {
      await connectDrive();
      syncStore.setConnected(true);
      // Identity pin check (ERD §7.10.2) — AWAITED as the pull/push
      // gate, same as BootGate's reconnect path. Fire-and-forget here
      // raced the probe: a wrong-account pick could reach the
      // pull/push branches below before the mismatch was recorded.
      // 'failed' (transient /about error) stays fail-open.
      await verifyIdentityAfterConnect();
      if (syncStore.getSnapshot().pendingIdentityMismatch !== null) {
        // Wrong account — the IdentityMismatchModal owns the next
        // step; don't probe or offer pull/push on top of it.
        setPhase({ kind: 'idle' });
        return;
      }
      setPhase({ kind: 'probing' });
      const remote = await getRemoteMeta();
      if (!remote) {
        // No canonical on Drive — first device. Push current local
        // state as the initial snapshot. With Yjs every push is just
        // an upload of the local doc; no special "force" primitive
        // needed.
        setPhase({ kind: 'pushing-initial' });
        await runManualSync();
        // Belt-and-suspenders: regardless of what runManualSync did
        // internally, the user has now connected Drive and committed
        // their state — local is no longer samples-only. (runPush
        // success also clears the flag, but if any inner path
        // skipped or short-circuited, this catches it.)
        clearLocalIsSamplesOnly();
        setPhase({ kind: 'idle' });
        return;
      }
      setPhase({ kind: 'remote-exists', remote });
    } catch (e) {
      setErr((e as Error).message);
      setPhase({ kind: 'idle' });
    }
  };

  const onPullRemote = async () => {
    if (phase.kind !== 'remote-exists') return;
    const remote = phase.remote;
    setPhase({ kind: 'pulling' });
    setErr(null);
    try {
      // Replace-vs-merge gate. The previous heuristic
      // (lastPulledSnapshotId === null) destroyed migrated data: a
      // user who ran tools/migrate + Settings → "Import from
      // snapshot" lands here with null lastPulled but real data in
      // local. Now: only replace when local IS actually
      // sample-seeded (set by boot.ts.seedFromSamples, cleared by
      // any user-authored write or by importLocalData). The
      // migration import path correctly clears the flag, so it
      // takes the merge branch and preserves the imported data.
      if (isLocalSamplesOnly()) {
        await replaceLocalFromRemote(remote);
      } else {
        await applyRemoteDryj(remote);
      }
      // Belt-and-suspenders: replaceLocalFromRemote clears the flag
      // on success and applyRemoteDryj's path is only reached when
      // the flag was already false, so this is redundant — but
      // keeping it makes the user-visible "I clicked Pull and Drive
      // is now my source of truth" intent durable against any inner
      // path bug.
      clearLocalIsSamplesOnly();
      setPhase({ kind: 'idle' });
    } catch (e) {
      setErr((e as Error).message);
      setPhase({ kind: 'remote-exists', remote });
    }
  };

  const onOverwriteRemote = async () => {
    if (phase.kind !== 'remote-exists') return;
    setErr(null);
    setPhase({ kind: 'pushing' });
    try {
      // v0.7: runForcePush bypasses the runPush preflight pull-merge,
      // so Drive's canonical becomes whatever this device has. The
      // CRDT layer in remote devices will still preserve any LOCAL
      // ops they had, but Drive's snapshot stops "remembering" the
      // ops it carried before this push — useful as a §7.7 rollback
      // escape hatch (user authored a snapshot via Settings → "Import
      // from snapshot" or via the migration script and wants Drive
      // to mirror it exactly).
      await runForcePush();
      // Belt-and-suspenders, same shape as onPullRemote.
      clearLocalIsSamplesOnly();
      setPhase({ kind: 'idle' });
    } catch (e) {
      setErr((e as Error).message);
      setPhase({ kind: 'idle' });
    }
  };

  const onCancel = async () => {
    setErr(null);
    try {
      await disconnectDrive();
      syncStore.setConnected(false);
      // Deliberate abort of the connect flow. The verify step above
      // may already have written a first-connect pin — clear it (and
      // the other cursors) or the §7.10.6 regression guard would
      // treat this user decision as an incident at every launch
      // (same shape as audit #37's disconnect case).
      recordExplicitDowngrade();
      syncStore.setDirtyCount(0);
    } finally {
      setPhase({ kind: 'idle' });
    }
  };

  const busy =
    phase.kind === 'authorizing' ||
    phase.kind === 'probing' ||
    phase.kind === 'pulling' ||
    phase.kind === 'pushing' ||
    phase.kind === 'pushing-initial';

  const buttonLabel = (() => {
    switch (phase.kind) {
      case 'authorizing':
        return t('sync.connect.authorizing');
      case 'probing':
        return t('sync.connect.probing');
      case 'pushing-initial':
        return t('sync.connect.pushingInitial');
      default:
        return t('sync.connect.button');
    }
  })();

  return (
    <div className="flex flex-col gap-3 pt-4">
      <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
        {t('sync.connect.heading')}
      </span>
      <button
        type="button"
        onClick={onConnect}
        disabled={busy || phase.kind === 'remote-exists'}
        className="flex items-start gap-3 self-start rounded-md border border-dashed border-ink-tertiary/40 px-4 py-3 text-left transition hover:border-ink-secondary hover:bg-surface-1 disabled:opacity-50"
      >
        <Cloud className="mt-0.5 h-4 w-4 text-ink-secondary" strokeWidth={1.6} />
        <div className="flex flex-col">
          <span className="text-sm font-medium text-ink-primary">{buttonLabel}</span>
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            {t('sync.connect.oauthHint')}
          </span>
        </div>
      </button>
      {err && (
        <p className="rounded-sm bg-surface-1 px-3 py-2 text-2xs text-warn">
          {err}
        </p>
      )}
      <p className="text-2xs text-ink-tertiary">
        {t('sync.connect.otherBackends')}
      </p>

      {phase.kind === 'remote-exists' && (
        <ConnectChoiceModal
          remote={phase.remote}
          onPull={onPullRemote}
          onOverwrite={onOverwriteRemote}
          onCancel={onCancel}
        />
      )}
      {(phase.kind === 'pulling' || phase.kind === 'pushing') && (
        <ConnectStatusModal
          text={
            phase.kind === 'pulling'
              ? t('sync.connect.pulling')
              : t('sync.connect.overwriting')
          }
        />
      )}
    </div>
  );
}

function ConnectChoiceModal({
  remote,
  onPull,
  onOverwrite,
  onCancel,
}: {
  remote: RemoteMeta;
  onPull: () => void;
  onOverwrite: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation('settings');
  const locale = useIntlLocale();
  return (
    <div
      role="dialog"
      aria-modal
      className="fixed inset-0 z-[200] flex items-center justify-center bg-ink-primary/40 px-6 backdrop-blur-sm"
    >
      <div className="w-full max-w-lg rounded-md bg-surface-0 px-5 py-5 shadow-xl">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            {t('sync.choice.heading')}
          </span>
          <p className="text-sm text-ink-primary">
            <Trans
              t={t}
              i18nKey="sync.choice.from"
              values={{
                device: remote.deviceLabel ?? t('sync.anotherDevice'),
                time: fmtAbsoluteIso(remote.modifiedTime, locale),
              }}
              components={{
                device: <span className="text-ink-secondary" />,
                time: <span className="text-ink-secondary" />,
              }}
            />
          </p>
          <p className="text-2xs text-ink-tertiary">
            {t('sync.choice.hint')}
          </p>
        </div>
        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            onClick={onPull}
            autoFocus
            className="rounded-md bg-ink-primary px-3 py-2 text-xs font-medium text-surface-0 transition hover:brightness-95"
          >
            {t('sync.choice.pull')}
          </button>
          <button
            type="button"
            onClick={onOverwrite}
            className="rounded-md bg-surface-2 px-3 py-2 text-xs font-medium text-ink-secondary transition hover:bg-surface-3 hover:text-ink-primary"
          >
            {t('sync.choice.overwrite')}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md px-3 py-2 text-xs font-medium text-ink-tertiary transition hover:text-ink-secondary"
          >
            {t('sync.choice.cancel')}
          </button>
        </div>
      </div>
    </div>
  );
}

function ConnectStatusModal({ text }: { text: string }) {
  return (
    <div
      role="dialog"
      aria-modal
      className="fixed inset-0 z-[200] flex items-center justify-center bg-ink-primary/40 px-6 backdrop-blur-sm"
    >
      <div className="flex w-full max-w-md items-center gap-3 rounded-md bg-surface-0 px-5 py-5 shadow-xl">
        <span
          aria-hidden
          className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-ink-tertiary border-t-transparent"
        />
        <span className="text-sm text-ink-secondary">{text}</span>
      </div>
    </div>
  );
}

// Settings → 同步 → 安全退出 (ERD §7.10.3 · v0.12 P6).
// Opens the DepartureGateModal so the user can verify their recent
// edits are on Drive before closing the window. The modal handles
// the push + retry + "leave anyway" branches.
function SafeQuitRow() {
  const { t } = useTranslation('settings');
  const status = useSyncStatus();
  const onSafeQuit = () => {
    syncStore.setShowDepartureGate(true);
  };
  return (
    <Row
      label={t('sync.safeQuit.label')}
      description={
        status.dirtyCount > 0
          ? t('sync.safeQuit.descriptionCount', { count: status.dirtyCount })
          : t('sync.safeQuit.description')
      }
      control={
        <button
          type="button"
          onClick={onSafeQuit}
          className="rounded-md bg-surface-1 px-3 py-1.5 text-xs font-medium text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary"
        >
          {t('sync.safeQuit.button')}
        </button>
      }
    />
  );
}

// Settings → 同步 → 已连接设备 (ERD §7.10.1 + §7.10.4 · v0.12 P5).
// Lists every device that has written a heartbeat to Drive · self
// + peers. Each peer row carries a "移除这台" affordance that
// deletes the heartbeat file from Drive (the peer's local data is
// untouched; if the peer reopens DayRail later it'll write a fresh
// heartbeat and reappear here).
function ConnectedDevicesPanel() {
  const { t } = useTranslation('settings');
  const [heartbeats, setHeartbeats] = useState<DeviceHeartbeat[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const selfId = getDeviceId();
  const selfLabel = getDeviceLabel();

  const refresh = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const hbs = await listHeartbeats();
      setHeartbeats(hbs);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const onRemove = async (deviceId: string) => {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(t('sync.devices.removeConfirm'))
    ) {
      return;
    }
    setRemovingId(deviceId);
    try {
      await deleteHeartbeat(deviceId);
      await refresh();
      // Re-run boot reconcile so mode + banner update immediately ·
      // P5 mode inference reads the fresh peer count.
      await runReconcileAtBoot();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setRemovingId(null);
    }
  };

  const peers = heartbeats.filter((hb) => hb.deviceId !== selfId);
  const selfHb = heartbeats.find((hb) => hb.deviceId === selfId);

  return (
    <div className="flex flex-col gap-3 border-b border-surface-2 px-1 pb-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col">
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            {t('sync.devices.heading')}
          </span>
          <span className="text-2xs text-ink-tertiary">
            {peers.length === 0
              ? t('sync.devices.onlySelf')
              : t('sync.devices.selfAndPeers', { count: peers.length })}
          </span>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          className="rounded-md bg-surface-1 px-2.5 py-1 text-2xs font-medium text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary disabled:opacity-50"
        >
          {loading ? t('sync.devices.loading') : t('sync.devices.refresh')}
        </button>
      </div>
      {err ? <p className="text-xs text-warn">{err}</p> : null}
      <ul className="flex flex-col gap-2">
        <li className="flex items-baseline justify-between gap-3 rounded-md bg-surface-1 px-3 py-2">
          <div className="flex min-w-0 flex-col">
            <span className="text-sm text-ink-primary">
              {selfLabel}{' '}
              <span className="text-2xs text-ink-tertiary">
                {t('sync.devices.thisDevice')}
              </span>
            </span>
            {selfHb ? (
              <span className="text-2xs text-ink-tertiary">
                {t('sync.devices.activity', {
                  activity: selfHb.lastActivityAt,
                  pushed: selfHb.lastPushedAt,
                })}
              </span>
            ) : (
              <span className="text-2xs text-ink-tertiary">
                {t('sync.devices.notPushedYet')}
              </span>
            )}
          </div>
        </li>
        {peers.map((hb) => (
          <li
            key={hb.deviceId}
            className="flex items-baseline justify-between gap-3 rounded-md bg-surface-1 px-3 py-2"
          >
            <div className="flex min-w-0 flex-col">
              <span className="text-sm text-ink-primary">{hb.deviceName}</span>
              <span className="text-2xs text-ink-tertiary">
                {t('sync.devices.activity', {
                  activity: hb.lastActivityAt,
                  pushed: hb.lastPushedAt,
                })}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void onRemove(hb.deviceId)}
              disabled={removingId === hb.deviceId}
              className="shrink-0 rounded-md px-2.5 py-1 text-2xs text-ink-tertiary transition hover:text-warn disabled:opacity-50"
            >
              {removingId === hb.deviceId
                ? t('sync.devices.removing')
                : t('sync.devices.remove')}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Synthesizes fake FieldConflicts against invented entity IDs and
// pushes them through `syncStore.setPendingConflict({ demo: true,
// ... })`. The panel mounts, lets the user click around (radios /
// 全用本地·云端 / 应用并推送 / 取消), but "应用并推送" is a
// no-op when demo=true (see SyncConflictPanel.onApply). Lets the
// user verify the UI without ever triggering a real Drive push or
// corrupting lastPulled state. Caller (ConflictDemoSection) gates
// on `import.meta.env.DEV` so the prod bundle drops this entirely.
function ConflictDemoRow() {
  const { t } = useTranslation('settings');
  const onTrigger = () => {
    // Empty remote bytes = valid Y.Doc serialization with no top-
    // level types. Carried for shape consistency only; the Apply
    // path bails before touching them.
    const emptyDoc = new Y.Doc();
    const emptyBytes = Y.encodeStateAsUpdate(emptyDoc);
    syncStore.setPendingConflict({
      demo: true,
      detectedAt: Date.now(),
      remoteBytes: emptyBytes,
      remoteSnapshotId: 'demo-fake-snapshot',
      conflicts: [
        {
          storeKey: 'tasks',
          entityId: 'demo-task-001',
          field: 'title',
          baseValue: t('sync.conflictDemo.baseTitle'),
          localValue: t('sync.conflictDemo.localTitle'),
          remoteValue: t('sync.conflictDemo.remoteTitle'),
        },
        {
          storeKey: 'tasks',
          entityId: 'demo-task-001',
          field: 'priority',
          baseValue: 'P1',
          localValue: 'P0',
          remoteValue: 'P2',
        },
        {
          storeKey: 'tasks',
          entityId: 'demo-task-002',
          field: '__entity__',
          baseValue: undefined,
          localValue: null, // null = "本地已删除"
          remoteValue: {
            id: 'demo-task-002',
            title: t('sync.conflictDemo.remoteTask'),
          },
        },
        {
          storeKey: 'reflections',
          entityId: 'demo-reflection-2026-05-10',
          field: 'body',
          baseValue: t('sync.conflictDemo.baseReflection'),
          localValue: t('sync.conflictDemo.localReflection'),
          remoteValue: t('sync.conflictDemo.remoteReflection'),
        },
        {
          storeKey: 'lines',
          entityId: 'demo-line-inbox',
          field: 'tags',
          baseValue: ['work'],
          localValue: ['work', 'urgent'],
          remoteValue: ['work', 'review'],
        },
      ],
    });
  };
  return (
    <Row
      label={t('sync.conflictDemo.label')}
      description={t('sync.conflictDemo.description')}
      control={
        <button
          type="button"
          onClick={onTrigger}
          className="rounded-md bg-surface-1 px-3 py-1.5 text-xs font-medium text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary"
        >
          {t('sync.conflictDemo.button')}
        </button>
      }
    />
  );
}

// Settings → 同步 → 远端状态. Side-by-side comparison of "what
// Drive actually holds" vs "what this device thinks Drive holds",
// plus a derived verdict line that names the next sync action.
// Reads Drive metadata (no body fetch) on mount + on manual refresh
// + after every successful sync (via syncStore subscription).
function RemoteStatePanel() {
  const { t } = useTranslation('settings');
  const locale = useIntlLocale();
  const status = useSyncStatus();
  const [remote, setRemote] = useState<RemoteMeta | null>(null);
  const [summary, setSummary] = useState<{
    canonicalPresent: boolean;
    historyCount: number;
    totalSizeBytes: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [lastFetchAt, setLastFetchAt] = useState<number | null>(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const [m, s] = await Promise.all([getRemoteMeta(), getRemoteSummary()]);
      setRemote(m);
      setSummary(s);
      setLastFetchAt(Date.now());
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  // Auto-refresh after a successful round-trip — `lastSync.at`
  // changes only when sync just completed.
  const lastSyncAt = status.lastSync?.at ?? 0;
  useEffect(() => {
    if (lastSyncAt > 0) void fetchAll();
  }, [lastSyncAt, fetchAll]);

  const localLastPulled = getLastPulledSnapshotId();
  const localDirty = status.dirtyCount;
  const verdict = deriveVerdict(remote, localLastPulled, localDirty);

  return (
    <div className="flex flex-col gap-3 border-b border-surface-2 px-1 pb-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col">
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            {t('sync.remote.heading')}
          </span>
          <span className="text-2xs text-ink-tertiary">
            {lastFetchAt
              ? t('sync.remote.fetchedAt', {
                  ago: fmtRelativeMs(Date.now() - lastFetchAt),
                })
              : t('sync.remote.notFetched')}
            {loading && t('sync.remote.fetchingSuffix')}
          </span>
        </div>
        <button
          type="button"
          onClick={() => void fetchAll()}
          disabled={loading}
          className="rounded-md bg-surface-1 px-3 py-1.5 text-xs font-medium text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary disabled:opacity-50"
        >
          {loading ? t('sync.remote.fetching') : t('sync.remote.refresh')}
        </button>
      </div>

      {err && (
        <p className="rounded-sm bg-surface-1 px-3 py-2 text-2xs text-warn">
          {t('sync.remote.fetchFailed', { message: err })}
        </p>
      )}

      <VerdictBanner verdict={verdict} />

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <KvBlock title={t('sync.remote.remoteTitle')}>
          {!remote ? (
            <KvLine
              k={t('sync.remote.status')}
              v={t('sync.remote.noCanonical')}
            />
          ) : (
            <>
              <KvLine k={t('sync.remote.file')} v="dayrail-snapshot.dryj" mono />
              <KvLine
                k={t('sync.remote.modified')}
                v={fmtAbsoluteIso(remote.modifiedTime, locale)}
              />
              <KvLine k="snapshotId" v={shortId(remote.snapshotId)} mono title={remote.snapshotId} />
              {remote.parentSnapshotId && (
                <KvLine
                  k="parent"
                  v={shortId(remote.parentSnapshotId)}
                  mono
                  title={remote.parentSnapshotId}
                />
              )}
              <KvLine
                k={t('sync.remote.writer')}
                v={remote.deviceLabel ?? t('sync.remote.unknown')}
              />
              <KvLine
                k={t('sync.remote.size')}
                v={remote.sizeBytes !== undefined ? fmtBytes(remote.sizeBytes) : '—'}
              />
            </>
          )}
        </KvBlock>
        <KvBlock title={t('sync.remote.localTitle')}>
          <KvLine
            k="lastPulledSnapshotId"
            v={localLastPulled ? shortId(localLastPulled) : '—'}
            mono
            title={localLastPulled ?? undefined}
          />
          <KvLine
            k={t('sync.remote.unpushed')}
            v={t('sync.remote.unpushedValue', { count: localDirty })}
          />
          <KvLine
            k={t('sync.remote.lastSync')}
            v={
              status.lastSync
                ? `${fmtRelativeMs(Date.now() - status.lastSync.at)} · ${status.lastSync.label}`
                : t('sync.remote.notSynced')
            }
          />
          <KvLine k={t('sync.remote.deviceName')} v={status.deviceLabel} />
        </KvBlock>
      </div>

      {summary && (
        <div className="flex items-center justify-between rounded-sm bg-surface-1 px-3 py-2 text-2xs text-ink-secondary">
          <span>
            <Trans
              t={t}
              i18nKey="sync.remote.history"
              values={{ count: summary.historyCount }}
              components={{ mono: <span className="font-mono" /> }}
            />
            {!summary.canonicalPresent && t('sync.remote.canonicalMissing')}
          </span>
          <span>
            <Trans
              t={t}
              i18nKey="sync.remote.totalSize"
              values={{ size: fmtBytes(summary.totalSizeBytes) }}
              components={{ mono: <span className="font-mono" /> }}
            />
          </span>
        </div>
      )}
    </div>
  );
}

type Verdict =
  | { kind: 'no-remote' }
  | { kind: 'in-sync' }
  | { kind: 'local-ahead'; n: number }
  | {
      kind: 'remote-ahead';
      /** Device that wrote the remote copy; null when unrecorded. */
      remoteDevice: string | null;
      localPending: number;
    }
  | { kind: 'unknown' };

function deriveVerdict(
  remote: RemoteMeta | null,
  localLastPulled: string | null,
  localDirty: number,
): Verdict {
  if (!remote) return { kind: 'no-remote' };
  if (!remote.snapshotId) return { kind: 'unknown' };
  const equal = remote.snapshotId === localLastPulled;
  if (equal && localDirty === 0) return { kind: 'in-sync' };
  if (equal && localDirty > 0) return { kind: 'local-ahead', n: localDirty };
  // v0.7: when both sides have changes, Yjs CRDT merges deterministically
  // on pull — no diverged surface needed.
  return {
    kind: 'remote-ahead',
    remoteDevice: remote.deviceLabel ?? null,
    localPending: localDirty,
  };
}

function VerdictBanner({ verdict }: { verdict: Verdict }) {
  const { t } = useTranslation('settings');
  const { tone, dot, text } = (() => {
    switch (verdict.kind) {
      case 'no-remote':
        return {
          tone: 'idle',
          dot: 'bg-ink-tertiary',
          text: t('sync.verdict.noRemote'),
        };
      case 'in-sync':
        return { tone: 'ok', dot: 'bg-ink-secondary', text: t('sync.verdict.inSync') };
      case 'local-ahead':
        return {
          tone: 'pending',
          dot: 'bg-warn/70',
          text: t('sync.verdict.localAhead', { count: verdict.n }),
        };
      case 'remote-ahead': {
        const device = verdict.remoteDevice ?? t('sync.anotherDevice');
        return {
          tone: 'pending',
          dot: 'bg-warn/70',
          text:
            verdict.localPending > 0
              ? t('sync.verdict.remoteAheadPending', {
                  device,
                  count: verdict.localPending,
                })
              : t('sync.verdict.remoteAhead', { device }),
        };
      }
      case 'unknown':
        return {
          tone: 'idle',
          dot: 'bg-ink-tertiary',
          text: t('sync.verdict.unknown'),
        };
    }
  })();
  return (
    <div
      className={clsx(
        'flex items-center gap-2 rounded-sm px-3 py-2 text-xs',
        tone === 'ok' && 'bg-surface-1 text-ink-primary',
        tone === 'pending' && 'bg-surface-1 text-ink-secondary',
        tone === 'warn' && 'bg-warn/10 text-ink-primary',
        tone === 'idle' && 'bg-surface-1 text-ink-tertiary',
      )}
    >
      <span aria-hidden className={clsx('h-1.5 w-1.5 shrink-0 rounded-full', dot)} />
      <span>{text}</span>
    </div>
  );
}

function KvBlock({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5 rounded-sm bg-surface-1 px-3 py-2.5">
      <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
        {title}
      </span>
      <div className="flex flex-col gap-0.5">{children}</div>
    </div>
  );
}

function KvLine({
  k,
  v,
  mono,
  title,
}: {
  k: string;
  v: string;
  mono?: boolean;
  title?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-2xs text-ink-tertiary">{k}</span>
      <span
        className={clsx(
          'truncate text-right text-xs',
          mono ? 'font-mono text-ink-secondary' : 'text-ink-primary',
        )}
        title={title}
      >
        {v}
      </span>
    </div>
  );
}

function shortId(id: string): string {
  if (!id) return '—';
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

function fmtBytes(n: number): string {
  if (!Number.isFinite(n)) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function DeviceLabelRow() {
  const { t } = useTranslation('settings');
  // Track the user override separately from the resolved display
  // value. Empty override input → fall back through autoDetected →
  // UA-derived. This way clearing the input restores the default
  // visibly via the placeholder; filling it back overrides again.
  const [override, setOverride] = useState<string>(() =>
    getDeviceLabelOverride(),
  );
  const persist = (next: string) => {
    setOverride(next);
    setDeviceLabel(next); // empty string clears the override key
    syncStore.setDeviceLabel(next || getDeviceLabel());
  };
  return (
    <Row
      label={t('sync.deviceLabel.label')}
      description={t('sync.deviceLabel.description')}
      control={
        <TextField
          value={override}
          onChange={persist}
          placeholder={getDeviceLabel()}
        />
      }
    />
  );
}

/** ERD §15.8 — autostart at login toggle. Tauri only; PWA hides the
 *  wrapper section. The state lives in the OS-side autostart entry,
 *  not in Y.Doc / localStorage: it's per-device and per-OS-user. */
function AutostartRow() {
  const { t } = useTranslation('settings');
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Hydrate from the OS-side autostart registration on mount.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mod = await import('@tauri-apps/plugin-autostart');
        const isOn = await mod.isEnabled();
        if (!cancelled) setEnabled(isOn);
      } catch (err) {
        if (!cancelled) setError((err as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  // Plugin enable/disable are idempotent at the OS layer, so a stray
  // double-click during the in-flight window is harmless — no
  // disabled flag needed on the toggle.
  const persist = async (next: boolean) => {
    setError(null);
    try {
      const mod = await import('@tauri-apps/plugin-autostart');
      if (next) await mod.enable();
      else await mod.disable();
      setEnabled(next);
    } catch (err) {
      setError((err as Error).message);
      // Re-sync the toggle UI to the true OS state on failure.
      try {
        const mod = await import('@tauri-apps/plugin-autostart');
        setEnabled(await mod.isEnabled());
      } catch {
        /* best-effort */
      }
    }
  };
  return (
    <Row
      label={t('advanced.autostart.label')}
      description={
        <>
          <Trans
            t={t}
            i18nKey="advanced.autostart.description"
            components={{ strong: <strong /> }}
          />
          {error && (
            <span className="block text-warn">
              {t('advanced.autostart.failed', { message: error })}
            </span>
          )}
        </>
      }
      control={
        <Toggle
          checked={enabled}
          onChange={(next) => void persist(next)}
        />
      }
    />
  );
}

function BootSyncChoiceRow() {
  const { t } = useTranslation('settings');
  const [choice, setChoice] = useState<BootSyncChoice>(() => getBootSyncChoice());
  const persist = (next: BootSyncChoice) => {
    setChoice(next);
    setBootSyncChoice(next);
  };
  return (
    <Row
      label={t('sync.bootChoice.label')}
      description={t('sync.bootChoice.description')}
      control={
        <Segmented
          value={choice}
          onChange={persist}
          options={[
            { key: 'auto-pull', label: t('sync.bootChoice.autoPull') },
            { key: 'ask', label: t('sync.bootChoice.ask') },
          ]}
        />
      }
    />
  );
}

function SyncNowRow() {
  const { t } = useTranslation('settings');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const onClick = async () => {
    setBusy(true);
    setErr(null);
    setHint(null);
    try {
      const outcome = await runManualSync();
      if (outcome.kind === 'offline') {
        setErr(t('sync.syncNow.offline'));
      } else if (outcome.kind === 'noop') {
        setHint(t('sync.syncNow.upToDate'));
      } else if (outcome.kind === 'pulled') {
        setHint(t('sync.syncNow.pulled'));
      }
      // 'pushed' falls through silently — the topbar status row +
      // last-sync timestamp already reflect the result.
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Row
      label={t('sync.syncNow.label')}
      description={t('sync.syncNow.description')}
      control={
        <div className="flex flex-col items-end gap-1">
          <button
            type="button"
            onClick={onClick}
            disabled={busy}
            className="rounded-md bg-surface-1 px-3 py-1.5 text-xs font-medium text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary disabled:opacity-50"
          >
            {busy ? t('sync.syncNow.busy') : t('sync.syncNow.button')}
          </button>
          {hint && (
            <span className="font-mono text-2xs text-ink-tertiary">{hint}</span>
          )}
          {err && (
            <span className="font-mono text-2xs text-warn">{err}</span>
          )}
        </div>
      }
    />
  );
}

function ReconnectDriveRow() {
  const { t } = useTranslation('settings');
  return (
    <Row
      label={t('sync.reconnect.label')}
      description={t('sync.reconnect.description')}
      control={<ReconnectDriveControl />}
    />
  );
}

function ReconnectDriveControl({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation('settings');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  const onClick = async () => {
    setBusy(true);
    setErr(null);
    setHint(null);
    try {
      await connectDrive();
      syncStore.setConnected(true);
      await verifyIdentityAfterConnect();

      if (syncStore.getSnapshot().pendingIdentityMismatch) {
        setHint(t('sync.reconnect.checkAccount'));
        return;
      }

      clearSyncProbeSuppressed();
      const outcome = await runManualSync();
      if (outcome.kind === 'offline') {
        setErr(t('sync.reconnect.stillOffline'));
      } else {
        setHint(t('sync.reconnect.done'));
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={onClick}
        disabled={busy}
        className={clsx(
          'rounded-md px-3 py-1.5 text-xs font-medium transition disabled:opacity-50',
          compact
            ? 'bg-ink-primary text-surface-0 hover:brightness-95'
            : 'bg-surface-1 text-ink-secondary hover:bg-surface-2 hover:text-ink-primary',
        )}
      >
        {busy ? t('sync.reconnect.busy') : t('sync.reconnect.button')}
      </button>
      {hint && (
        <span className="font-mono text-2xs text-ink-tertiary">{hint}</span>
      )}
      {err && (
        <span
          className={clsx(
            'font-mono text-2xs text-warn',
            compact && 'max-w-52 text-right',
          )}
        >
          {err}
        </span>
      )}
    </div>
  );
}

function DisconnectRow() {
  const { t } = useTranslation('settings');
  const [busy, setBusy] = useState(false);
  const onClick = async () => {
    if (!window.confirm(t('sync.disconnect.confirm'))) return;
    setBusy(true);
    try {
      await disconnectDrive();
      syncStore.setConnected(false);
      // The user just DELIBERATELY downgraded to Local-only (confirmed
      // above). Clear the pin + sync cursors — same semantics as the
      // ModeRegressionModal's "明确降级" button. Leaving the pin
      // behind made the §7.10.6 regression guard treat this decision
      // as an incident and re-raise the modal on every launch
      // (audit #37); the guard is for downgrades the user DIDN'T
      // choose.
      recordExplicitDowngrade();
      syncStore.setDirtyCount(0);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Row
      label={t('sync.disconnect.label')}
      description={t('sync.disconnect.description')}
      control={
        <button
          type="button"
          onClick={onClick}
          disabled={busy}
          className="rounded-md bg-surface-1 px-3 py-1.5 text-xs font-medium text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary disabled:opacity-50"
        >
          {busy ? t('sync.disconnect.busy') : t('sync.disconnect.button')}
        </button>
      }
    />
  );
}

// v0.7 (ERD §7.7) safety net · download the live Y.Doc as a `.dryj`
// container. Round-trips cleanly through `<ImportSnapshotRow />`,
// the migration script's output, and the Drive history list. Useful
// before risky operations (mass deletes, schema upgrades) or as a
// pre-flight backup separate from Drive's rolling 14-snapshot history.
function DownloadSnapshotRow() {
  const { t } = useTranslation('settings');
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // Tauri path uses native save dialog so the user picks the
  // destination explicitly (no more silent dump into Downloads).
  // PWA path keeps the legacy <a download> behaviour because
  // browsers don't expose a save-picker we can reliably hook into.
  const onClick = async () => {
    setBusy(true);
    setErr(null);
    setHint(null);
    try {
      if (isTauriRuntime()) {
        const { exportLocalSnapshotToUserPath } = await import(
          '@/lib/sync/backupController'
        );
        const ok = await exportLocalSnapshotToUserPath();
        if (ok) setHint(t('sync.export.exported'));
      } else {
        const filename = exportDryjSnapshot(getDeviceId(), getDeviceLabel());
        setHint(t('sync.snapshot.downloaded', { filename }));
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Row
      label={t('sync.snapshot.label')}
      description={t('sync.snapshot.description')}
      control={
        <div className="flex flex-col items-end gap-1">
          <button
            type="button"
            onClick={() => void onClick()}
            disabled={busy}
            className="rounded-md bg-surface-1 px-3 py-1.5 text-xs font-medium text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary disabled:opacity-50"
          >
            {busy ? t('sync.export.generating') : t('sync.snapshot.button')}
          </button>
          {hint && (
            <span className="font-mono text-2xs text-ink-tertiary">{hint}</span>
          )}
          {err && (
            <span className="font-mono text-2xs text-warn">{err}</span>
          )}
        </div>
      }
    />
  );
}

// v0.7 (ERD §7.7) safety net · replace local Y.Doc from a `.dryj`
// the user supplies. Three roles:
//   1. v0.6 → v0.7 one-shot migration (after running the migration
//      script in tools/migrate/).
//   2. Manual recovery from a Drive history entry the user previously
//      downloaded.
//   3. Last-ditch rollback if Yjs ever produces a surprising merge
//      (CRDT shouldn't, but this is the escape hatch the file-header
//      "safety net" comment refers to).
//
// Importing replaces the local OPFS file and reloads the page so the
// boot path picks up the new state cleanly. The previous local state
// is gone after import — use "Download snapshot" first if you want a
// fallback.
// Single source of truth for the import-confirm copy. Tauri and PWA
// paths both land here so a phrasing change (e.g. wording softening,
// translation pass) only needs editing once.
const importConfirmMessage = (filename: string): string =>
  i18n.t('settings:sync.import.confirm', { filename });

function ImportSnapshotRow() {
  const { t } = useTranslation('settings');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Tauri WKWebView's HTML5 `<input type="file">` returns a File whose
  // `arrayBuffer()` reads as empty for binary content (encountered
  // during the v0.9.0→v0.9.1 incident recovery). On Tauri we route
  // through the native dialog plugin instead, which returns a path
  // we read via the fs plugin. PWA stays on the HTML5 input — works
  // everywhere we've tested it.
  const onPick = async () => {
    setErr(null);
    if (isTauriRuntime()) {
      setBusy(true);
      try {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const path = await open({
          multiple: false,
          filters: [
            { name: 'DayRail snapshot', extensions: ['dryj'] },
          ],
        });
        if (!path) {
          setBusy(false);
          return;
        }
        const filename = String(path).split('/').pop() ?? 'snapshot.dryj';
        if (!window.confirm(importConfirmMessage(filename))) {
          setBusy(false);
          return;
        }
        const { readFile } = await import('@tauri-apps/plugin-fs');
        const bytes = await readFile(String(path));
        await importLocalDataFromBytes(bytes, { sourceLabel: filename });
      } catch (e2) {
        setErr((e2 as Error).message);
        setBusy(false);
      }
      return;
    }
    inputRef.current?.click();
  };
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file later
    if (!file) return;
    if (!window.confirm(importConfirmMessage(file.name))) {
      return;
    }
    setBusy(true);
    try {
      // importLocalData stashes bytes, wipes OPFS, then reloads.
      // Returns only when something fails before the reload kicks in.
      await importLocalData(file);
    } catch (e2) {
      setErr((e2 as Error).message);
      setBusy(false);
    }
  };
  return (
    <Row
      label={t('sync.import.label')}
      description={t('sync.import.description')}
      control={
        <div className="flex flex-col items-end gap-1">
          <input
            ref={inputRef}
            type="file"
            accept=".dryj,application/octet-stream"
            onChange={onFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => void onPick()}
            disabled={busy}
            className="rounded-md bg-surface-1 px-3 py-1.5 text-xs font-medium text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary disabled:opacity-50"
          >
            {busy ? t('sync.import.busy') : t('sync.import.button')}
          </button>
          {err && (
            <span className="font-mono text-2xs text-warn">{err}</span>
          )}
        </div>
      }
    />
  );
}

// Settings → 同步 → 本地数据 → 自动备份列表.
//
// Tauri-only. Lists `.dryj` backups under `app_data_dir()/backups/`
// written automatically before high-risk actions (pre-update,
// pre-import, pre-force-push). Each row offers Restore (re-imports
// the backup as if user picked it), Export (native save dialog →
// copy to user-chosen path), and Delete. Auto-refreshes on
// expand and after destructive ops.
//
// Why this exists: v0.9.0→v0.9.1 incident showed we had no last-
// line-of-defense backup before destructive ops. The user happened
// to have done a manual `.dryj` download earlier that day, which
// was the only thing that saved the data. This component makes
// that safety net automatic instead of "user remembered to back up".
// ERD §15.12 — let the user point auto-backups at their own folder and
// tune the retention count. Both persist to localStorage (backupPrefs)
// and are read by backupController before each backup_* invoke.
function BackupConfigRows() {
  const { t } = useTranslation('settings');
  const [dir, setDir] = useState<string | null>(() => getBackupDir());
  const [defaultDir, setDefaultDir] = useState<string | null>(null);
  const [maxCount, setMaxCount] = useState<number>(() => getBackupMaxCount());
  const [draftMax, setDraftMax] = useState<string>(() =>
    String(getBackupMaxCount()),
  );
  const [picking, setPicking] = useState(false);

  useEffect(() => subscribeBackupDir((next) => setDir(next)), []);
  useEffect(
    () =>
      subscribeBackupMaxCount((next) => {
        setMaxCount(next);
        setDraftMax(String(next));
      }),
    [],
  );
  useEffect(() => {
    void import('@/lib/sync/backupController')
      .then((m) => m.backupDefaultDir())
      .then((d) => setDefaultDir(d))
      .catch(() => {});
  }, []);

  const pickDir = async () => {
    setPicking(true);
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const chosen = await open({
        title: t('sync.backupConfig.pickTitle'),
        directory: true,
        defaultPath: dir ?? defaultDir ?? undefined,
      });
      if (chosen) setBackupDir(String(chosen));
    } catch {
      // user cancelled / dialog unavailable — leave the current dir
    } finally {
      setPicking(false);
    }
  };

  const commitMax = () => {
    const n = Number.parseInt(draftMax, 10);
    if (Number.isFinite(n)) {
      setBackupMaxCount(n); // clamps + notifies → effect syncs draft
    } else {
      setDraftMax(String(maxCount));
    }
  };

  const smallBtn =
    'rounded-md bg-surface-1 px-3 py-1.5 text-xs font-medium text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary disabled:opacity-50';

  return (
    <>
      <Row
        label={t('sync.backupConfig.dirLabel')}
        description={
          dir
            ? t('sync.backupConfig.dirCurrent', { dir })
            : defaultDir
              ? t('sync.backupConfig.dirDefaultWithPath', { dir: defaultDir })
              : t('sync.backupConfig.dirDefault')
        }
        control={
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void pickDir()}
              disabled={picking}
              className={smallBtn}
            >
              {picking ? '…' : t('sync.backupConfig.change')}
            </button>
            {dir && (
              <button
                type="button"
                onClick={() => setBackupDir(null)}
                className={smallBtn}
              >
                {t('sync.backupConfig.resetDefault')}
              </button>
            )}
          </div>
        }
      />
      <Row
        label={t('sync.backupConfig.maxLabel')}
        description={t('sync.backupConfig.maxDescription', {
          min: MIN_MAX_BACKUPS,
          max: MAX_MAX_BACKUPS,
        })}
        control={
          <input
            type="number"
            min={MIN_MAX_BACKUPS}
            max={MAX_MAX_BACKUPS}
            value={draftMax}
            onChange={(e) => setDraftMax(e.target.value)}
            onBlur={commitMax}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            }}
            className="w-20 rounded-md bg-surface-1 px-3 py-1.5 text-right text-sm tabular-nums text-ink-primary outline-none transition focus:bg-surface-2"
          />
        }
      />
    </>
  );
}

function AutoBackupListRow() {
  const { t } = useTranslation('settings');
  const locale = useIntlLocale();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<BackupEntry[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busyOp, setBusyOp] = useState<string | null>(null);

  const refresh = async () => {
    setErr(null);
    try {
      const { listBackups } = await import('@/lib/sync/backupController');
      setItems(await listBackups());
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  useEffect(() => {
    if (open) void refresh();
  }, [open]);

  const restore = async (entry: BackupEntry) => {
    if (
      !window.confirm(
        t('sync.autoBackup.restoreConfirm', { filename: entry.filename }),
      )
    ) {
      return;
    }
    setBusyOp(`restore-${entry.filename}`);
    try {
      const { readBackup } = await import('@/lib/sync/backupController');
      const { importLocalDataFromBytes } = await import('@/lib/importData');
      const bytes = await readBackup(entry.filename);
      await importLocalDataFromBytes(bytes, { sourceLabel: entry.filename });
      // importLocalDataFromBytes triggers reload — control never
      // returns here on success.
    } catch (e) {
      setErr((e as Error).message);
      setBusyOp(null);
    }
  };

  const exportTo = async (entry: BackupEntry) => {
    setBusyOp(`export-${entry.filename}`);
    try {
      const { exportBackupToUserPath } = await import(
        '@/lib/sync/backupController'
      );
      await exportBackupToUserPath(entry);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusyOp(null);
    }
  };

  const remove = async (entry: BackupEntry) => {
    if (
      !window.confirm(
        t('sync.autoBackup.deleteConfirm', { filename: entry.filename }),
      )
    ) {
      return;
    }
    setBusyOp(`delete-${entry.filename}`);
    try {
      const { deleteBackup } = await import('@/lib/sync/backupController');
      await deleteBackup(entry.filename);
      await refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusyOp(null);
    }
  };

  return (
    <Row
      label={t('sync.autoBackup.label')}
      description={t('sync.autoBackup.description')}
      control={
        <div className="flex flex-col items-end gap-1">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="rounded-md bg-surface-1 px-3 py-1.5 text-xs font-medium text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary"
          >
            {open ? t('sync.autoBackup.collapse') : t('sync.autoBackup.manage')}
          </button>
          {open && (
            <div className="mt-2 flex w-[420px] flex-col gap-2 rounded-md bg-surface-1 p-3">
              {items === null && (
                <span className="font-mono text-2xs text-ink-tertiary">
                  {t('sync.autoBackup.loading')}
                </span>
              )}
              {items !== null && items.length === 0 && (
                <span className="text-xs text-ink-tertiary">
                  {t('sync.autoBackup.empty')}
                </span>
              )}
              {items !== null && items.length > 0 && (
                <ul className="flex flex-col gap-1.5">
                  {items.map((it) => (
                    <li
                      key={it.filename}
                      className="flex flex-col gap-1 rounded-sm bg-surface-0 px-3 py-2"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono text-2xs text-ink-secondary">
                          {fmtAbsoluteIso(it.created_at, locale)}
                        </span>
                        <span className="font-mono text-2xs text-ink-tertiary">
                          {it.reason} · {fmtBytes(it.size_bytes)}
                        </span>
                      </div>
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => void restore(it)}
                          disabled={busyOp !== null}
                          className="rounded-sm bg-surface-2 px-2 py-0.5 text-2xs text-ink-secondary transition hover:bg-surface-3 hover:text-ink-primary disabled:opacity-50"
                        >
                          {busyOp === `restore-${it.filename}`
                            ? '…'
                            : t('sync.autoBackup.restore')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void exportTo(it)}
                          disabled={busyOp !== null}
                          className="rounded-sm bg-surface-2 px-2 py-0.5 text-2xs text-ink-secondary transition hover:bg-surface-3 hover:text-ink-primary disabled:opacity-50"
                        >
                          {busyOp === `export-${it.filename}`
                            ? '…'
                            : t('sync.autoBackup.export')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void remove(it)}
                          disabled={busyOp !== null}
                          className="rounded-sm bg-surface-2 px-2 py-0.5 text-2xs text-ink-tertiary transition hover:bg-surface-3 hover:text-warn disabled:opacity-50"
                        >
                          {busyOp === `delete-${it.filename}`
                            ? '…'
                            : t('sync.autoBackup.delete')}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {err && (
                <span className="font-mono text-2xs text-warn">{err}</span>
              )}
            </div>
          )}
        </div>
      }
    />
  );
}

function BackupHistoryRow() {
  const { t } = useTranslation('settings');
  // ERD §7.8 P5 · default-open. v1.0 promotes backup history from
  // a hidden subview to first-class — it's the user's rollback
  // surface when smart-diff's silent same-direction / orthogonal /
  // conflict-resolved merge produces a state they want to undo.
  const [items, setItems] = useState<HistoryEntry[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const refresh = async () => {
    setErr(null);
    try {
      const list = await listHistory();
      setItems(list);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  useEffect(() => {
    if (items === null) void refresh();
  }, [items]);
  return (
    <div className="flex flex-col">
      <Row
        label={t('sync.history.label')}
        description={t('sync.history.description')}
        control={
          <button
            type="button"
            onClick={() => void refresh()}
            className="rounded-md bg-surface-1 px-3 py-1.5 text-xs font-medium text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary"
          >
            {t('sync.history.refresh')}
          </button>
        }
      />
      <div className="flex flex-col gap-2 px-1 pb-3">
        {err && (
          <p className="rounded-sm bg-surface-1 px-3 py-2 text-2xs text-warn">{err}</p>
        )}
        {items === null && (
          <p className="text-2xs text-ink-tertiary">{t('sync.history.loading')}</p>
        )}
        {items && items.length === 0 && (
          <p className="text-2xs text-ink-tertiary">{t('sync.history.empty')}</p>
        )}
        {items && items.length > 0 && (
          <ul className="flex flex-col gap-1.5">
            {items.map((it) => (
              <BackupHistoryItem key={it.fileId} entry={it} onMutated={refresh} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function BackupHistoryItem({
  entry,
  onMutated,
}: {
  entry: HistoryEntry;
  onMutated: () => void;
}) {
  const { t } = useTranslation('settings');
  const locale = useIntlLocale();
  const [busy, setBusy] = useState<
    null | 'preview' | 'rollback' | 'download' | 'delete'
  >(null);
  const [err, setErr] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState<Uint8Array | null>(null);
  const onPreview = async () => {
    setBusy('preview');
    setErr(null);
    try {
      const bytes = await downloadDryjById(entry.fileId);
      decodeDryj(bytes); // validate
      setPreviewing(bytes);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const onRollback = async () => {
    // Auto-backup gate: snapshot current local BEFORE replacing it, so
    // the user can always recover whatever they had before this
    // rollback. ERD §7.8 P5 ("回滚 + 反悔" gate).
    const desktop = isTauriRuntime();
    const backupNote = desktop
      ? t('sync.history.backupNoteDesktop')
      : t('sync.history.backupNoteWeb');
    if (!window.confirm(t('sync.history.rollbackConfirm', { backupNote })))
      return;
    setBusy('rollback');
    setErr(null);
    try {
      // (1) Auto-backup current local first. Desktop writes to the
      // managed app-dir store (no Downloads clutter); the PWA has no
      // store so it downloads a .dryj instead.
      if (desktop) {
        const { autoBackup } = await import('@/lib/sync/backupController');
        await autoBackup('pre-rollback');
      } else {
        exportDryjSnapshot(getDeviceId(), getDeviceLabel());
      }
      // (2) Download the history bytes and replace local.
      const bytes = await downloadDryjById(entry.fileId);
      decodeDryj(bytes); // validate
      replaceFromRemote(bytes);
      // (3) Force-push so Drive's canonical mirrors the rollback
      // immediately (other devices' next sync will smart-diff
      // against this new canonical).
      await runForcePush();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const onDownload = async () => {
    setBusy('download');
    setErr(null);
    try {
      const bytes = await downloadDryjById(entry.fileId);
      if (isTauriRuntime()) {
        // Match the v0.9.7 desktop convention: native save dialog
        // instead of silently dumping into Downloads. Consistent with
        // 「下载本地快照」 + 「自动备份 → 导出」.
        const { save } = await import('@tauri-apps/plugin-dialog');
        const dest = await save({
          title: t('sync.history.exportTitle'),
          defaultPath: entry.filename,
          filters: [{ name: 'DayRail snapshot', extensions: ['dryj'] }],
        });
        if (dest) {
          const { writeFile } = await import('@tauri-apps/plugin-fs');
          await writeFile(String(dest), bytes);
        }
      } else {
        // PWA path keeps the legacy `<a download>` flow — browsers
        // don't expose a save-picker we can hook into reliably.
        const blob = new Blob([bytes as BlobPart], {
          type: 'application/octet-stream',
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = entry.filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const onDelete = async () => {
    if (!window.confirm(t('sync.history.deleteConfirm'))) return;
    setBusy('delete');
    setErr(null);
    try {
      await deleteHistoryEntry(entry.fileId);
      onMutated();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <li className="flex flex-col gap-1 rounded-sm bg-surface-1 px-3 py-2">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <span className="text-xs text-ink-primary">
            {entry.deviceLabel || t('sync.history.unknownDevice')} ·{' '}
            {fmtAbsoluteIso(entry.modifiedTime, locale)}
          </span>
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            {entry.filename}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onPreview}
            disabled={busy !== null}
            className="rounded-sm bg-surface-2 px-2 py-1 text-2xs font-medium text-ink-secondary hover:bg-surface-3 hover:text-ink-primary disabled:opacity-50"
          >
            {busy === 'preview'
              ? t('sync.history.previewing')
              : t('sync.history.preview')}
          </button>
          <button
            type="button"
            onClick={onRollback}
            disabled={busy !== null}
            className="rounded-sm bg-surface-2 px-2 py-1 text-2xs font-medium text-ink-secondary hover:bg-warn hover:text-surface-0 disabled:opacity-50"
          >
            {busy === 'rollback'
              ? t('sync.history.rollingBack')
              : t('sync.history.rollback')}
          </button>
          <button
            type="button"
            onClick={onDownload}
            disabled={busy !== null}
            className="rounded-sm bg-surface-2 px-2 py-1 text-2xs font-medium text-ink-secondary hover:bg-surface-3 hover:text-ink-primary disabled:opacity-50"
          >
            {t('sync.history.download')}
          </button>
          <button
            type="button"
            onClick={onDelete}
            disabled={busy !== null}
            className="rounded-sm bg-surface-2 px-2 py-1 text-2xs font-medium text-ink-secondary hover:bg-warn hover:text-surface-0 disabled:opacity-50"
          >
            {t('sync.history.delete')}
          </button>
        </div>
      </div>
      {err && <p className="font-mono text-2xs text-warn">{err}</p>}
      {previewing && (
        <RollbackPreviewModal
          historyBytes={previewing}
          entry={entry}
          onClose={() => setPreviewing(null)}
          onConfirmRollback={async () => {
            setPreviewing(null);
            await onRollback();
          }}
        />
      )}
    </li>
  );
}

// Rollback preview · summarizes the snapshotDiff between the live
// local Y.Doc and the chosen history snapshot. Counts only (added /
// removed / modified entities) — gives the user a sense of blast
// radius without committing to a full diff viewer in P5's "low (纯
// UI)" scope. Per-store breakdown is the meaningful axis ("4 tasks
// will reappear, 12 reflections will be lost"); per-entity sample
// listing is left for follow-up if needed.
function RollbackPreviewModal({
  historyBytes,
  entry,
  onClose,
  onConfirmRollback,
}: {
  historyBytes: Uint8Array;
  entry: HistoryEntry;
  onClose: () => void;
  onConfirmRollback: () => Promise<void>;
}) {
  const { t } = useTranslation('settings');
  const locale = useIntlLocale();
  const stats = useMemo(() => computeRollbackStats(historyBytes), [historyBytes]);
  return (
    <div
      role="dialog"
      aria-modal
      className="fixed inset-0 z-[210] flex items-center justify-center bg-ink-primary/40 px-6 backdrop-blur-sm"
    >
      <div className="w-full max-w-xl rounded-md bg-surface-0 shadow-xl">
        <div className="flex flex-col gap-4 px-5 py-5">
          <div className="flex flex-col gap-1">
            <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
              {t('sync.rollbackPreview.heading')}
            </span>
            <p className="text-sm text-ink-primary">
              <Trans
                t={t}
                i18nKey="sync.rollbackPreview.source"
                values={{
                  device: entry.deviceLabel || t('sync.history.unknownDevice'),
                  time: fmtAbsoluteIso(entry.modifiedTime, locale),
                }}
                components={{ value: <span className="text-ink-secondary" /> }}
              />
            </p>
            <p className="text-2xs text-ink-tertiary">
              {t('sync.rollbackPreview.intro')}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <Stat
              label={t('sync.rollbackPreview.added')}
              value={stats.added}
              hint={t('sync.rollbackPreview.addedHint')}
            />
            <Stat
              label={t('sync.rollbackPreview.removed')}
              value={stats.removed}
              hint={t('sync.rollbackPreview.removedHint')}
              warn
            />
            <Stat
              label={t('sync.rollbackPreview.modified')}
              value={stats.modified}
              hint={t('sync.rollbackPreview.modifiedHint')}
            />
          </div>

          {stats.byStore.length > 0 && (
            <div className="rounded-md border border-surface-3 px-3 py-2">
              <div className="mb-1 font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
                {t('sync.rollbackPreview.byStore')}
              </div>
              <ul className="flex flex-col gap-0.5 font-mono text-2xs text-ink-secondary">
                {stats.byStore.map(
                  (s: RollbackStats['byStore'][number]) => (
                    <li key={s.storeKey}>
                      {s.storeKey} · +{s.added} / -{s.removed} / ~{s.modified}
                    </li>
                  ),
                )}
              </ul>
            </div>
          )}

          <p className="rounded-md bg-surface-1 px-3 py-2 text-2xs text-ink-tertiary">
            <Trans
              t={t}
              i18nKey="sync.rollbackPreview.tip"
              components={{ strong: <strong /> }}
            />
          </p>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md bg-surface-2 px-3 py-1.5 text-xs font-medium text-ink-secondary transition hover:bg-surface-3 hover:text-ink-primary"
            >
              {t('sync.rollbackPreview.cancel')}
            </button>
            <button
              type="button"
              onClick={() => void onConfirmRollback()}
              className="rounded-md bg-warn px-3 py-1.5 text-xs font-medium text-surface-0 transition hover:brightness-95"
            >
              {t('sync.rollbackPreview.confirm')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  warn,
}: {
  label: string;
  value: number;
  hint: string;
  warn?: boolean;
}) {
  return (
    <div
      className={
        warn
          ? 'rounded-md border border-warn/40 bg-warn/5 px-3 py-2'
          : 'rounded-md border border-surface-3 bg-surface-1 px-3 py-2'
      }
    >
      <div className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
        {label}
      </div>
      <div
        className={
          warn
            ? 'mt-0.5 text-lg font-semibold text-warn'
            : 'mt-0.5 text-lg font-semibold text-ink-primary'
        }
      >
        {value}
      </div>
      <div className="font-mono text-[10px] text-ink-tertiary">{hint}</div>
    </div>
  );
}

interface RollbackStats {
  added: number;
  removed: number;
  modified: number;
  byStore: Array<{
    storeKey: string;
    added: number;
    removed: number;
    modified: number;
  }>;
}

function computeRollbackStats(historyBytes: Uint8Array): RollbackStats {
  // Clone the live Y.Doc so snapshotDiff doesn't read mid-mutation.
  const currentBytes = exportYDocAsUpdate();
  const currentDoc = new Y.Doc();
  Y.applyUpdate(currentDoc, currentBytes);
  const historyDoc = new Y.Doc();
  Y.applyUpdate(historyDoc, decodeDryj(historyBytes).update);
  const keys = unionTopLevelKeys([currentDoc, historyDoc]);
  // Direction: current → history. So `added` = in history but not
  // current (would be restored on rollback); `removed` = in current
  // but not history (would be lost). `classify` itself isn't needed
  // here — we just want the raw diff counts.
  const diff = snapshotDiff(currentDoc, historyDoc, keys);
  const byStoreMap = new Map<
    string,
    { added: number; removed: number; modified: number }
  >();
  let added = 0;
  let removed = 0;
  let modified = 0;
  for (const c of diff.changes) {
    if (c.kind === 'added') added++;
    else if (c.kind === 'removed') removed++;
    else if (c.kind === 'modified') modified++;
    const bucket =
      byStoreMap.get(c.storeKey) ?? { added: 0, removed: 0, modified: 0 };
    if (c.kind === 'added') bucket.added++;
    else if (c.kind === 'removed') bucket.removed++;
    else bucket.modified++;
    byStoreMap.set(c.storeKey, bucket);
  }
  // Bridge the classify import so the prod bundle keeps the symbol —
  // future P5.x preview can show classification (same-direction /
  // orthogonal / conflict) too.
  void classify;
  void applyImportedUpdate;
  return {
    added,
    removed,
    modified,
    byStore: [...byStoreMap.entries()]
      .map(([storeKey, v]) => ({ storeKey, ...v }))
      .sort(
        (a, b) =>
          b.added + b.removed + b.modified - (a.added + a.removed + a.modified),
      ),
  };
}

// Called during render; the calling components subscribe via
// useTranslation, so a language switch re-renders them.
function fmtRelativeMs(ms: number): string {
  if (ms < 60_000) return i18n.t('settings:time.justNow');
  const min = Math.round(ms / 60_000);
  if (min < 60) return i18n.t('settings:time.minutesAgo', { count: min });
  const hr = Math.round(min / 60);
  if (hr < 24) return i18n.t('settings:time.hoursAgo', { count: hr });
  const day = Math.round(hr / 24);
  return i18n.t('settings:time.daysAgo', { count: day });
}

// Same fields as a bare `toLocaleString()`, but in the UI language
// instead of the browser default.
const ABSOLUTE_DATE_TIME: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
};

function fmtAbsoluteIso(iso: string, locale: string): string {
  if (!iso) return '';
  try {
    return formatDate(new Date(iso), ABSOLUTE_DATE_TIME, locale);
  } catch {
    return iso;
  }
}


// ============ AI ============
//
// ERD §6.6 v0.8.2 — OpenAI-compatible generic client.
//
// Three Y.Doc-synced fields (Base URL / Model / Background / aiEnabled)
// plus one local-only field (API key, in browser localStorage). The
// dichotomy follows §6.6 "userProfile field-split policy": settings
// inside the channel sync; the credential opening the channel does not.

const AI_BASE_URL_DEFAULT = 'https://openrouter.ai/api/v1';
const AI_MODEL_DEFAULT = 'meta-llama/llama-3.1-8b-instruct:free';

type TestConnectionState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ok' }
  | { kind: 'error'; message: string; bodyExcerpt?: string };

type ModelListState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ok'; models: string[] }
  | { kind: 'error'; message: string; bodyExcerpt?: string };

const MODEL_DATALIST_ID = 'ai-model-list';

/** Map any error from the AI client into the shared `{ kind: 'error',
 *  message, bodyExcerpt? }` UI state. Carries through `bodyExcerpt`
 *  when present so the bridge / provider's own error body is visible
 *  in-place — without it, "[provider-error] Provider returned 503"
 *  is opaque. */
function toErrorState(
  err: unknown,
): { kind: 'error'; message: string; bodyExcerpt?: string } {
  if (err instanceof AiClientError) {
    return {
      kind: 'error',
      message: `[${err.kind}] ${err.message}`,
      ...(err.bodyExcerpt && err.bodyExcerpt.trim().length > 0
        ? { bodyExcerpt: err.bodyExcerpt }
        : {}),
    };
  }
  return {
    kind: 'error',
    message: (err as Error).message ?? String(err),
  };
}

export function AISection() {
  const { t } = useTranslation('settings');
  const userProfile = useStore((s) => s.userProfile);
  const setAiEnabled = useStore((s) => s.setAiEnabled);
  const setAiBaseUrl = useStore((s) => s.setAiBaseUrl);
  const setAiModel = useStore((s) => s.setAiModel);
  const setUserBackground = useStore((s) => s.setUserBackground);

  const aiEnabled = userProfile?.aiEnabled === true;
  const baseUrl = userProfile?.aiBaseUrl ?? '';
  const model = userProfile?.aiModel ?? '';
  const background = userProfile?.background ?? '';

  const [apiKey, setApiKeyLocal] = useState<string>(() => getAiApiKey());
  const aiLocale = useAiLanguagePref();
  useEffect(() => {
    const unsub = subscribeAiApiKey(setApiKeyLocal);
    return unsub;
  }, []);
  const handleApiKeyChange = useCallback((next: string) => {
    setAiApiKey(next);
    setApiKeyLocal(next);
  }, []);

  const [testState, setTestState] = useState<TestConnectionState>({ kind: 'idle' });
  const [modelListState, setModelListState] = useState<ModelListState>({ kind: 'idle' });
  const handleBackgroundCommit = useCallback(
    (next: string | undefined) => {
      void setUserBackground(next ?? '');
    },
    [setUserBackground],
  );
  const handleTestConnection = useCallback(async () => {
    setTestState({ kind: 'loading' });
    try {
      const out = await callChatCompletion({
        baseUrl: (baseUrl || AI_BASE_URL_DEFAULT).trim(),
        apiKey,
        model: (model || AI_MODEL_DEFAULT).trim(),
        messages: [
          { role: 'system', content: 'Reply with the single word OK and nothing else.' },
          { role: 'user', content: 'ping' },
        ],
      });
      if (out.trim().length === 0) {
        setTestState({
          kind: 'error',
          message: t('ai.test.emptyReply'),
        });
        return;
      }
      setTestState({ kind: 'ok' });
    } catch (err) {
      setTestState(toErrorState(err));
    }
  }, [apiKey, baseUrl, model, t]);
  const handleListModels = useCallback(async () => {
    setModelListState({ kind: 'loading' });
    try {
      const out = await listModels({
        baseUrl: (baseUrl || AI_BASE_URL_DEFAULT).trim(),
        apiKey,
      });
      const ids = out
        .map((m) => m.id)
        .filter((id, i, arr) => id.length > 0 && arr.indexOf(id) === i)
        .sort();
      setModelListState({ kind: 'ok', models: ids });
    } catch (err) {
      setModelListState(toErrorState(err));
    }
  }, [apiKey, baseUrl]);

  return (
    <SettingsSectionShell
      overline={t('ai.overline')}
      title={t('ai.title')}
      description={t('ai.description')}
    >
      <Row
        label={t('ai.enable.label')}
        description={t('ai.enable.description')}
        control={
          <Toggle
            checked={aiEnabled}
            onChange={(next) => void setAiEnabled(next)}
            label="AI"
          />
        }
      />

      {aiEnabled && (
        <>
          <Row
            label="Base URL"
            description={
              <Trans
                t={t}
                i18nKey="ai.baseUrl.description"
                components={{ code: <code className="font-mono text-2xs" /> }}
              />
            }
            control={
              <TextField
                value={baseUrl}
                onChange={(next) => void setAiBaseUrl(next)}
                placeholder={AI_BASE_URL_DEFAULT}
                mono
                className="w-[300px]"
              />
            }
          />

          <Row
            label="API key"
            description={
              <Trans
                t={t}
                i18nKey="ai.apiKey.description"
                components={{
                  strong: <strong className="text-ink-secondary" />,
                  link: <OpenRouterKeysLink />,
                }}
              />
            }
            control={
              <TextField
                type="password"
                value={apiKey}
                onChange={handleApiKeyChange}
                placeholder="sk-or-v1-..."
                mono
                className="w-[260px]"
              />
            }
          />

          <Row
            label="Model"
            description={
              <Trans
                t={t}
                i18nKey="ai.model.description"
                components={{ code: <code className="font-mono text-2xs" /> }}
              />
            }
            control={
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  list={
                    modelListState.kind === 'ok' &&
                    modelListState.models.length > 0
                      ? MODEL_DATALIST_ID
                      : undefined
                  }
                  value={model}
                  onChange={(e) => void setAiModel(e.target.value)}
                  placeholder={AI_MODEL_DEFAULT}
                  className={clsx(
                    'rounded-md bg-surface-1 px-3 py-1.5 text-sm text-ink-primary outline-none transition focus:bg-surface-2',
                    'placeholder:text-ink-tertiary/70',
                    'font-mono tabular-nums',
                    'w-[300px]',
                  )}
                />
                {modelListState.kind === 'ok' &&
                  modelListState.models.length > 0 && (
                    <datalist id={MODEL_DATALIST_ID}>
                      {modelListState.models.map((id) => (
                        <option key={id} value={id} />
                      ))}
                    </datalist>
                  )}
                <button
                  type="button"
                  onClick={() => void handleListModels()}
                  disabled={modelListState.kind === 'loading'}
                  title={t('ai.model.refreshTitle')}
                  className={clsx(
                    'rounded-md border px-2.5 py-1.5 text-xs transition',
                    modelListState.kind === 'loading'
                      ? 'cursor-wait border-ink-tertiary/40 text-ink-tertiary'
                      : 'border-ink-tertiary/60 text-ink-primary hover:bg-surface-2',
                  )}
                >
                  {modelListState.kind === 'loading'
                    ? t('ai.model.loading')
                    : t('ai.model.refresh')}
                </button>
              </div>
            }
          />
          {modelListState.kind === 'ok' && (
            <p className="text-xs text-ink-tertiary">
              {modelListState.models.length > 0
                ? t('ai.model.found', { count: modelListState.models.length })
                : t('ai.model.empty')}
            </p>
          )}
          {modelListState.kind === 'error' && (
            <ErrorPanel state={modelListState} />
          )}

          <Row
            label={t('ai.test.label')}
            description={t('ai.test.description')}
            control={
              <button
                type="button"
                onClick={() => void handleTestConnection()}
                disabled={testState.kind === 'loading'}
                className={clsx(
                  'rounded-md border px-3 py-1.5 text-xs transition',
                  testState.kind === 'loading'
                    ? 'cursor-wait border-ink-tertiary/40 text-ink-tertiary'
                    : 'border-ink-tertiary/60 text-ink-primary hover:bg-surface-2',
                )}
              >
                {testState.kind === 'loading'
                  ? t('ai.test.busy')
                  : t('ai.test.button')}
              </button>
            }
          />
          {testState.kind === 'ok' && (
            <p className="text-xs text-ok">{t('ai.test.ok')}</p>
          )}
          {testState.kind === 'error' && <ErrorPanel state={testState} />}

          <Row
            label={t('ai.language.label')}
            description={t('ai.language.description')}
            control={
              <Segmented
                value={aiLocale}
                onChange={setAiLanguagePref}
                options={[
                  { key: 'ui', label: t('ai.language.followUi') },
                  // Language names stay in their own script (see the
                  // interface-language row).
                  { key: 'zh-CN', label: '简体中文' }, // i18n-ignore
                  { key: 'en', label: 'English' },
                ]}
              />
            }
          />

          <div className="hairline-t flex flex-col gap-2 py-4">
            <header className="flex flex-col gap-1">
              <h3 className="text-sm font-medium text-ink-primary">
                {t('ai.background.title')}
              </h3>
              <p className="text-xs text-ink-tertiary">
                <Trans
                  t={t}
                  i18nKey="ai.background.description"
                  components={{ code: <code className="font-mono text-2xs" /> }}
                />
              </p>
            </header>
            <MarkdownField
              value={background}
              onCommit={handleBackgroundCommit}
              placeholder={t('ai.background.placeholder')}
              dialogTitle={t('ai.background.dialogTitle')}
              ariaLabel={t('ai.background.ariaLabel')}
            />
          </div>
        </>
      )}
    </SettingsSectionShell>
  );
}

/** `<link>` target in the API key row: the OpenRouter keys page with
 *  the external-link icon after the text `<Trans>` passes in. */
function OpenRouterKeysLink({ children }: { children?: React.ReactNode }) {
  return (
    <ExternalAnchor
      href="https://openrouter.ai/keys"
      className="text-ink-primary underline underline-offset-2 hover:text-ink-secondary"
    >
      {children} <ExternalLink className="inline h-3 w-3" strokeWidth={1.8} />
    </ExternalAnchor>
  );
}

/** Display a classified AI error with optional body-excerpt drawer.
 *  Used by both 「测试连接」 and 「刷新可选模型」 paths so the bridge /
 *  provider's own error body is surfaced — without it we'd just show
 *  `[provider-error] Provider returned 503` and the user has no way
 *  to see what the upstream actually said. */
function ErrorPanel({
  state,
}: {
  state: { kind: 'error'; message: string; bodyExcerpt?: string };
}) {
  const { t } = useTranslation('settings');
  return (
    <div className="flex flex-col gap-1 text-xs">
      <p className="text-warn">✗ {state.message}</p>
      {state.bodyExcerpt && (
        <details className="text-2xs text-ink-tertiary">
          <summary className="cursor-pointer hover:text-ink-secondary">
            {t('ai.errorBody')}
          </summary>
          <pre className="mt-1 whitespace-pre-wrap break-words rounded-sm bg-surface-1 p-2 font-mono text-ink-secondary">
            {state.bodyExcerpt}
          </pre>
        </details>
      )}
    </div>
  );
}

// ============ Advanced ============

export function AdvancedSection() {
  const { t } = useTranslation('settings');
  const [ignoreThreshold, setIgnoreThreshold] = useState('7');
  const [archivedInStats, setArchivedInStats] = useState(true);

  return (
    <SettingsSectionShell
      overline="Advanced"
      title={t('advanced.title')}
      description={t('advanced.description')}
    >
      <Row
        label={t('advanced.ignoreThreshold.label')}
        description={t('advanced.ignoreThreshold.description')}
        control={
          <div className="flex items-center gap-2">
            <TextField
              type="number"
              value={ignoreThreshold}
              onChange={setIgnoreThreshold}
              mono
              className="w-[80px]"
            />
            <span className="text-sm text-ink-tertiary">
              {t('advanced.ignoreThreshold.unit')}
            </span>
          </div>
        }
      />
      <Row
        label={t('advanced.archivedInStats.label')}
        description={t('advanced.archivedInStats.description')}
        control={
          <Toggle
            checked={archivedInStats}
            onChange={setArchivedInStats}
            label="archived-in-stats"
          />
        }
      />
      <Row
        label={t('advanced.dateFormats.label')}
        description={t('advanced.dateFormats.description')}
        control={
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            {t('advanced.dateFormats.below')}
          </span>
        }
      />
      <div className="hairline-t mt-1 flex flex-col gap-0.5 py-4">
        <KeyValue
          label={t('advanced.dateFormats.todayHeader')}
          value="Fri · 17 Apr 2026"
          mono
        />
        <KeyValue label="Cycle pager" value="C1 · Apr 13 – Apr 19" mono />
        <KeyValue
          label={t('advanced.dateFormats.cycleDay')}
          value="Mon 13"
          mono
        />
        <KeyValue label="Review period" value="C1 · Apr 13 – Apr 19" mono />
        <KeyValue
          label={t('advanced.dateFormats.pendingGroup')}
          value={t('advanced.dateFormats.pendingGroupExample')}
          mono
        />
      </div>
      <UpgradeBackupPrefRow />
      {isTauriRuntime() && (
        <div className="hairline-t mt-6 flex flex-col pt-4">
          <span className="pb-2 font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            {t('advanced.desktop')}
          </span>
          <AutostartRow />
        </div>
      )}
      <BackupSection />
      <DangerZone />
    </SettingsSectionShell>
  );
}

function BackupSection() {
  const { t } = useTranslation('settings');
  // v0.7: JSON download stays as a human-readable inspection format
  // (and v0.6 export-format compatibility for users still on v0.6).
  // Round-trip restore uses .dryj instead — see Settings → 同步 →
  // 「下载本地快照」/「从快照导入」for the binary path. v0.6 JSON
  // backups must be converted via tools/migrate/migrate-json-to-yjs.ts
  // before they can be re-imported into v0.7.
  return (
    <div className="hairline-t mt-1 pt-6">
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            Backup
          </span>
          <h3 className="text-sm text-ink-primary">
            {t('advanced.jsonExport.title')}
          </h3>
          <p className="text-xs text-ink-tertiary">
            {t('advanced.jsonExport.description')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => exportLocalData()}
            className="inline-flex items-center gap-1.5 rounded-md border border-hairline/60 px-3 py-1.5 text-xs text-ink-secondary transition hover:border-ink-secondary hover:bg-surface-2 hover:text-ink-primary"
          >
            <Archive className="h-3.5 w-3.5" strokeWidth={1.6} />
            {t('advanced.jsonExport.button')}
          </button>
        </div>
      </div>
    </div>
  );
}

function DangerZone() {
  const { t } = useTranslation('settings');
  const [resetting, setResetting] = useState(false);

  const handleReset = async () => {
    if (!window.confirm(t('advanced.reset.confirm'))) return;
    setResetting(true);
    try {
      await resetLocalData();
    } catch (err) {
      setResetting(false);
      window.alert(
        t('advanced.reset.failed', {
          message: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  };

  return (
    <div className="hairline-t mt-1 pt-6">
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            Danger zone
          </span>
          <h3 className="text-sm text-ink-primary">{t('advanced.reset.title')}</h3>
          <p className="text-xs text-ink-tertiary">
            {t('advanced.reset.description')}
          </p>
        </div>
        <button
          type="button"
          onClick={handleReset}
          disabled={resetting}
          className="inline-flex items-center gap-1.5 self-start rounded-md border border-hairline/60 px-3 py-1.5 text-xs text-ink-secondary transition hover:border-red-500/60 hover:bg-red-500/5 hover:text-red-500 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
          {resetting ? t('advanced.reset.busy') : t('advanced.reset.button')}
        </button>
      </div>
    </div>
  );
}

// ============ About ============

interface StorageStatus {
  label: string;
  persisted: boolean | null; // null = unsupported / unknown
  usage?: string; // human-readable "12.3 MB / 2.1 GB"
  refresh: () => Promise<void>;
  request: () => Promise<void>;
}

/** Reads back whether OPFS is persistent. Boot already calls
 *  `navigator.storage.persist()` once, but localhost + fresh installs
 *  are often denied — Chrome uses a "site engagement" heuristic. The
 *  `request()` call below re-tries on a user gesture, which carries
 *  more weight than the boot-time auto-call. */
function useStorageStatus(): StorageStatus {
  const { t } = useTranslation('settings');
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [usage, setUsage] = useState<string | undefined>(undefined);

  const refresh = async () => {
    if (typeof navigator === 'undefined' || !('storage' in navigator)) {
      setPersisted(null);
      return;
    }
    const s = navigator.storage;
    try {
      const ok = typeof s.persisted === 'function' ? await s.persisted() : null;
      setPersisted(ok);
    } catch {
      setPersisted(null);
    }
    try {
      if (typeof s.estimate === 'function') {
        const est = await s.estimate();
        if (est.usage != null && est.quota != null) {
          setUsage(`${formatBytes(est.usage)} / ${formatBytes(est.quota)}`);
        }
      }
    } catch {
      // no-op — estimate() is a nice-to-have
    }
  };

  const request = async () => {
    if (typeof navigator === 'undefined' || !('storage' in navigator)) return;
    const s = navigator.storage;
    if (typeof s.persist !== 'function') return;
    try {
      await s.persist();
    } catch {
      // swallow — we'll just re-check below
    }
    await refresh();
  };

  useEffect(() => {
    void refresh();
  }, []);

  const label =
    persisted === true
      ? t('about.storage.persisted')
      : persisted === false
        ? t('about.storage.notPersisted')
        : persisted === null
          ? t('about.storage.unsupported')
          : t('about.storage.unknown');

  return { label, persisted, usage, refresh, request };
}

function StorageStatusRow({ storage }: { storage: StorageStatus }) {
  const { t } = useTranslation('settings');
  const [requesting, setRequesting] = useState(false);
  const handleRequest = async () => {
    setRequesting(true);
    try {
      await storage.request();
    } finally {
      setRequesting(false);
    }
  };
  return (
    <div className="flex items-center justify-between gap-3 py-0.5">
      <span className="text-sm text-ink-tertiary">
        {t('about.storagePersistence')}
      </span>
      <div className="flex items-center gap-2">
        <span
          className={clsx(
            'text-sm',
            storage.persisted === true
              ? 'text-ink-primary'
              : storage.persisted === false
                ? 'text-warn'
                : 'text-ink-secondary',
          )}
        >
          {storage.label}
        </span>
        {storage.persisted === false && (
          <button
            type="button"
            onClick={() => void handleRequest()}
            disabled={requesting}
            title={t('about.storage.requestTitle')}
            className="rounded-sm border border-hairline/60 px-2 py-0.5 text-xs text-ink-secondary transition hover:border-ink-secondary hover:bg-surface-2 hover:text-ink-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            {requesting
              ? t('about.storage.requesting')
              : t('about.storage.request')}
          </button>
        )}
      </div>
    </div>
  );
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function AboutSection() {
  const { t } = useTranslation('settings');
  const storage = useStorageStatus();
  return (
    <SettingsSectionShell overline="About" title={t('about.title')}>
      <div className="flex flex-col items-start gap-6 pt-2">
        <div className="flex items-center gap-4">
          <DayRailMarkLarge />
          <div className="flex flex-col">
            <span className="text-xl font-medium text-ink-primary">DayRail</span>
            <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
              Stay on the Rail
            </span>
          </div>
        </div>

        <div className="hairline-t flex w-full flex-col gap-0.5 py-4">
          <KeyValue label={t('about.version')} value={`v${__APP_VERSION__}`} mono />
          <KeyValue
            label={t('about.build')}
            value={`${__APP_BUILD_DATE__} · ${__APP_GIT_SHA__}`}
            mono
          />
          <KeyValue
            label={t('about.environment')}
            value={import.meta.env.DEV ? t('about.devEnvironment') : 'PROD'}
            mono
          />
          <KeyValue label={t('about.license')} value="MIT" />
          <KeyValue label={t('about.maintainer')} value="FreeJolan" />
          {/* PWA-only · the persistence indicator advertises a real
              browser eviction risk that doesn't apply to Tauri (per-app
              isolated WebKit storage, no shared quota). Showing
              "未启用（可能被回收）" on desktop is misleading — it
              reports a state that has no equivalent risk. Storage usage
              still renders in both runtimes since byte-count info is
              independently useful. */}
          {!isTauriRuntime() && <StorageStatusRow storage={storage} />}
          {storage.usage && (
            <KeyValue label={t('about.storageUsage')} value={storage.usage} mono />
          )}
        </div>

        <UpdateCheckRow />

        <div className="flex flex-col gap-1">
          <ExternalAnchor
            href="https://dayrail-web-dusky.vercel.app/privacy.html"
            className="inline-flex items-center gap-1.5 text-sm text-ink-primary underline underline-offset-4 hover:text-ink-secondary"
          >
            {t('about.privacy')}
            <ExternalLink className="h-3 w-3" strokeWidth={1.8} />
          </ExternalAnchor>
          <ExternalAnchor
            href="https://dayrail-web-dusky.vercel.app/terms.html"
            className="inline-flex items-center gap-1.5 text-sm text-ink-secondary underline underline-offset-4 hover:text-ink-primary"
          >
            {t('about.terms')}
            <ExternalLink className="h-3 w-3" strokeWidth={1.8} />
          </ExternalAnchor>
          <ExternalAnchor
            href="https://github.com/FreeJolan/dayrail"
            className="inline-flex items-center gap-1.5 text-sm text-ink-primary underline underline-offset-4 hover:text-ink-secondary"
          >
            {t('about.source')}
            <ExternalLink className="h-3 w-3" strokeWidth={1.8} />
          </ExternalAnchor>
          <ExternalAnchor
            href="https://github.com/FreeJolan/dayrail/issues"
            className="inline-flex items-center gap-1.5 text-sm text-ink-secondary underline underline-offset-4 hover:text-ink-primary"
          >
            {t('about.contribute')}
            <ExternalLink className="h-3 w-3" strokeWidth={1.8} />
          </ExternalAnchor>
        </div>

        <p className="max-w-xl text-xs text-ink-tertiary">
          {t('about.blurb')}
        </p>

        <p className="text-xs text-ink-tertiary/80">
          <Sparkles className="mr-1 inline h-3 w-3" strokeWidth={1.8} />
          Powered by Inter + JetBrains Mono + Noto Sans SC + Radix Colors.
        </p>
      </div>
    </SettingsSectionShell>
  );
}

function DayRailMarkLarge() {
  return (
    <svg
      width={56}
      height={56}
      viewBox="0 0 28 28"
      aria-label="DayRail"
      className="shrink-0 text-ink-primary"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
    >
      <path d="M4 18 C 10 10, 18 10, 24 18" />
      <path d="M8 18 C 12 12, 16 12, 20 18" />
      <line x1="3" y1="18" x2="25" y2="18" strokeWidth={1} opacity={0.5} />
    </svg>
  );
}

// ------------------------------------------------------------------
// Manual update check row — hosts "检查更新" + last-check-at + an
// inline "已是最新版本" flash for the no-op branch. When an update
// is waiting, an inline "升级" CTA appears alongside (mirroring the
// global UpdateBanner so users who live in Settings have a direct
// path). Both routes funnel through `useUpgradeFlow` (ERD §13.5 /
// §13.8).
// ------------------------------------------------------------------

function UpdateCheckRow() {
  const { t } = useTranslation('settings');
  const { checkNow, lastCheckedAt, status } = useVersionUpdate();
  const { requestUpgrade, surface: upgradeSurface } = useUpgradeFlow();
  const [flash, setFlash] = useState<'up-to-date' | null>(null);
  // The label is derived at render (so it follows the UI language);
  // this tick re-renders every 30s so "N minutes ago" doesn't freeze
  // while the user is parked on the About page.
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);
  const relative = formatRelativeCheck(lastCheckedAt);

  const handleClick = async () => {
    setFlash(null);
    const outcome = await checkNow();
    if (outcome === 'up-to-date') {
      setFlash('up-to-date');
      window.setTimeout(() => setFlash(null), 2500);
    }
    // 'needs-update' surfaces the inline 升级 button below + the
    // global UpdateBanner; both lead to the same useUpgradeFlow.
  };

  const busy = status === 'checking';
  const updateReady = status === 'needs-update';
  return (
    <div className="flex w-full flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={handleClick}
        disabled={busy}
        className="inline-flex items-center gap-1.5 rounded-md border border-hairline/60 bg-surface-0 px-3 py-1.5 text-xs text-ink-primary transition hover:border-ink-tertiary hover:bg-surface-1 disabled:opacity-60"
      >
        {busy ? t('about.update.checking') : t('about.update.check')}
      </button>
      {updateReady && (
        <button
          type="button"
          onClick={requestUpgrade}
          className="inline-flex items-center gap-1.5 rounded-md bg-cta px-3 py-1.5 text-xs font-medium text-cta-foreground transition hover:bg-cta-hover"
        >
          <ArrowUp className="h-3 w-3" strokeWidth={2} />
          {t('about.update.upgrade')}
        </button>
      )}
      <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
        {flash === 'up-to-date' ? t('about.update.upToDate') : relative}
      </span>
      {upgradeSurface}
    </div>
  );
}

// ------------------------------------------------------------------
// Backup-before-upgrade preference. Three-way segmented control
// bound to localStorage via `lib/upgradePref`. Manually flipping
// this back to "询问" overrides whatever the dialog's "Remember my
// choice" checkbox previously wrote — this row is the single source
// of truth for the preference. ERD §13.8.
// ------------------------------------------------------------------

function UpgradeBackupPrefRow() {
  const { t } = useTranslation('settings');
  const [pref, setPrefState] = useState<UpgradePref>(() => getUpgradePref());
  useEffect(() => subscribeUpgradePref((next) => setPrefState(next)), []);
  const handleChange = (next: UpgradePref) => {
    setPrefState(next);
    setUpgradePref(next);
  };
  return (
    <div className="hairline-t flex w-full items-start justify-between gap-6 py-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-sm font-medium text-ink-primary">
          {t('advanced.upgradeBackup.label')}
        </span>
        <p className="text-xs text-ink-tertiary">
          {t('advanced.upgradeBackup.description')}
        </p>
      </div>
      <Segmented<UpgradePref>
        value={pref}
        onChange={handleChange}
        options={[
          { key: 'ask', label: t('advanced.upgradeBackup.ask') },
          { key: 'always', label: t('advanced.upgradeBackup.always') },
          { key: 'never', label: t('advanced.upgradeBackup.never') },
        ]}
      />
    </div>
  );
}

function formatRelativeCheck(ts: number | null): string {
  if (ts == null) return i18n.t('settings:about.update.neverChecked');
  const sec = Math.floor((Date.now() - ts) / 1000);
  if (sec < 5) return i18n.t('settings:about.update.justNow');
  if (sec < 60) return i18n.t('settings:time.secondsAgo', { count: sec });
  const min = Math.floor(sec / 60);
  if (min < 60) return i18n.t('settings:time.minutesAgo', { count: min });
  const hr = Math.floor(min / 60);
  if (hr < 24) return i18n.t('settings:time.hoursAgo', { count: hr });
  const day = Math.floor(hr / 24);
  return i18n.t('settings:time.daysAgo', { count: day });
}
