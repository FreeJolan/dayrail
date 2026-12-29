import { safeStorageGet, safeStorageSet } from '@/lib/safeStorage';
import { ResizableSidebar } from './ResizableSidebar';
import { useScheduleTasks } from '@/lib/useScheduleTasks';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Boxes,
  Calendar,
  FileText,
  Inbox,
  Layers,
  LineChart,
  ListChecks,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sun,
  Trash2,
  Wand2,
} from 'lucide-react';
import { clsx } from 'clsx';
import { selectPendingQueue, useStore } from '@dayrail/core';
import { useSyncStatus } from '@/lib/sync/syncStore';
import { useSyncClassification } from '@/lib/sync/useSyncClassification';
import {
  type SyncStatusClassification,
} from '@dayrail/core';
import { getLastSuccessAt } from '@/lib/sync/identity';
import { useTranslation } from 'react-i18next';
import i18n from '@/i18n';
import { applyTheme } from '@/lib/theme';
import { formatNumber } from '@/i18n/format';
import { formatAgo, formatPullFailingFor, formatPushFailingFor } from '@/i18n/durations';

const VIEWS = [
  { key: 'today', icon: Sun, path: '/' },
  { key: 'cycle', icon: Layers, path: '/cycle' },
  { key: 'calendar', icon: Calendar, path: '/calendar' },
  { key: 'tasks', icon: ListChecks, path: '/tasks' },
  { key: 'pending', icon: Inbox, path: '/pending' },
  { key: 'review', icon: LineChart, path: '/review' },
] as const;

const CONFIG = [
  { key: 'template', icon: FileText, path: '/templates' },
  { key: 'trash', icon: Trash2, path: '/tasks/trash' },
  { key: 'settings', icon: Settings, path: '/settings' },
] as const;

type View = (typeof VIEWS)[number] | (typeof CONFIG)[number];
export type NavKey = View['key'];
const COLLAPSE_KEY = 'dayrail.sidenav.collapsed';

interface SideNavProps {
  onOpenStaging: () => void;
  onToggleBacklog: () => void;
}

export function SideNav({ onOpenStaging, onToggleBacklog }: SideNavProps) {
  const { t } = useTranslation('shell');
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [compact] = useState(() => window.matchMedia('(max-width: 1119px)'));
  const [narrow, setNarrow] = useState(compact.matches);
  const [expandedOnce, setExpandedOnce] = useState(false);
  useEffect(() => { setExpandedOnce(false); }, [pathname]);
  const [folded, setFolded] = useState(() => safeStorageGet(COLLAPSE_KEY) === '1');
  const collapsed = narrow ? !expandedOnce : folded;

  useEffect(() => {
    const resize = () => {
      setNarrow(compact.matches);
      setExpandedOnce(false);
    };
    compact.addEventListener('change', resize);
    return () => compact.removeEventListener('change', resize);
  }, [compact]);

  function toggle() {
    if (narrow) return setExpandedOnce(!expandedOnce);
    safeStorageSet(COLLAPSE_KEY, folded ? '0' : '1');
    setFolded(!folded);
  }

  const tasks = useScheduleTasks();
  const taskOccurrences = useStore((s) => s.taskOccurrences);
  const railRevisions = useStore((s) => s.railRevisions);
  const railTombstones = useStore((s) => s.railTombstones);
  const pendingCount = useMemo(
    () =>
      selectPendingQueue({
        tasks,
        taskOccurrences,
        railRevisions,
        railTombstones,
      }).length,
    [tasks, taskOccurrences, railRevisions, railTombstones],
  );

  const row = clsx(
    'relative flex h-9 shrink-0 items-center rounded-[8px] text-sm text-ink-secondary hover:bg-surface-0/60 hover:text-ink-primary',
    collapsed ? 'justify-center' : 'gap-2 px-2.5',
  );
  function view({ key, icon: Icon, path }: View) {
    const active = (pathname === path || pathname.startsWith(path + '/')) &&
      !(key === 'tasks' && pathname === '/tasks/trash');
    const count = key === 'pending' && pendingCount ? formatNumber(pendingCount) : '';
    const label = t(`nav.${key}` as const);
    return (
      <button
        key={key}
        type="button"
        aria-current={active ? 'page' : undefined}
        title={collapsed ? label : undefined}
        aria-label={count ? label + ' (' + count + ')' : label}
        onClick={() => { setExpandedOnce(false); navigate(path); }}
        className={clsx(row, active && 'bg-surface-0 font-medium !text-ink-primary shadow-sm hover:!bg-surface-0')}
      >
        <Icon className={clsx('size-[17px] shrink-0', active && 'text-cta')} strokeWidth={1.75} />
        {!collapsed && <span className="truncate">{label}</span>}
        {count && (collapsed ? (
          <span className="absolute right-1 top-1 size-1.5 rounded-full bg-cta" />
        ) : (
          <span className="ml-auto rounded-sm bg-surface-0/75 px-1.5 text-xs tabular-nums">{count}</span>
        ))}
      </button>
    );
  }

  const foldLabel = t(collapsed ? 'nav.expand' : 'nav.collapse');
  return (
    <div className={clsx('shrink-0', narrow && 'w-14')}
      onKeyDown={(e) => { if (e.key === 'Escape') setExpandedOnce(false); }}>
      {narrow && expandedOnce && (
        <button type="button" className="fixed inset-0 z-[46] bg-black/10" tabIndex={-1}
          aria-hidden onClick={toggle} />
      )}
      <ResizableSidebar
        side="left"
        open={!collapsed}
        className={clsx('w-14', narrow && expandedOnce
          ? 'fixed inset-y-0 left-0 z-[47] bg-[var(--frame)] shadow-lg'
          : 'relative h-full')}
      >
        <div className="flex h-full flex-col overflow-y-auto">
          <div className={clsx('flex h-14 shrink-0 items-center', collapsed ? 'justify-center' : 'gap-1.5 px-3')}>
            {!collapsed && <><DayRailMark /><span className="flex-1 font-semibold tracking-tight">DayRail</span></>}
            <button
              type="button" onClick={toggle} aria-expanded={!collapsed} aria-label={foldLabel} title={foldLabel}
              className="rounded-sm p-2 text-ink-secondary hover:bg-surface-0/60"
            >
              {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            </button>
          </div>
          <nav className="flex flex-1 flex-col gap-1 px-2">
            {VIEWS.map(view)}
            <div className="mx-2 my-2 h-px shrink-0 bg-hairline/40" />
            {[
              { key: 'proposals' as const, icon: Wand2, shortcut: 'g a', onClick: onOpenStaging },
              { key: 'backlog' as const, icon: Boxes, shortcut: 'g b', onClick: onToggleBacklog },
            ].map(({ key, icon: Icon, shortcut, onClick }) => (
              <button key={key} type="button" className={row} onClick={() => { setExpandedOnce(false); onClick(); }}
                aria-label={t(`nav.${key}` as const)} title={t(`nav.${key}` as const) + ' (' + shortcut + ')'}>
                <Icon className="size-[17px] shrink-0" strokeWidth={1.75} />
                {!collapsed && <>{t(`nav.${key}` as const)}<kbd className="ml-auto text-[11px] text-ink-tertiary">{shortcut}</kbd></>}
              </button>
            ))}
            <div className="nav-landscape">
              {!collapsed && <RailBridge />}
            </div>
            {CONFIG.map(view)}
          </nav>
          <div className={clsx('mx-2 mt-2 flex shrink-0 border-t border-hairline/40 py-2', collapsed ? 'flex-col items-center' : 'items-center justify-between')}>
            <SyncIndicator collapsed={collapsed} />
            <button type="button"
              onClick={() => applyTheme(document.documentElement.classList.contains('dark') ? 'light' : 'dark')}
              className="rounded-sm p-2 text-ink-secondary hover:bg-surface-0/60">
              <span className="block dark:hidden" title={t('nav.dark')}>
                <Moon size={15} /><span className="sr-only">{t('nav.dark')}</span>
              </span>
              <span className="hidden dark:block" title={t('nav.light')}>
                <Sun size={15} /><span className="sr-only">{t('nav.light')}</span>
              </span>
            </button>
          </div>
        </div>
      </ResizableSidebar>
    </div>
  );
}

function RailBridge() {
  return (
    <svg className="w-full" viewBox="0 0 200 102" aria-hidden="true" fill="none" preserveAspectRatio="xMidYMax meet">
     <circle cx="134" cy="29" r="17" fill="var(--sun)"/>
     <path d="M0 58Q14 47 34 48T78 42 Q102 32 131 42Q163 50 200 33V91H0Z" fill="var(--ridge)"/>
     <path d="M0 37C49 40 52 60 111 56S167 30 206 35V82H0Z" fill="var(--hill)"/>
     <path d="M0 63Q65 43 119 59T200 50V96H0Z" fill="var(--frame)"/>
     <g stroke="var(--sketch)" strokeWidth="1" opacity=".85">
     <path d="M-8 64C23 49 67 50 111 48S164 37 208 38 M-8 68C23 52 67 53 111 51S164 40 208 41" />
     <path d="M43 55v19M69 53v23M94 52v24M119 50v23M144 46v17 M169 42v13 M43 64q13-17 26-1 12-17 25-1 12-17 25-2 12-18 25-5 12-18 25-4" opacity=".65"/>
     <path d="M51 53v-9h5m41 5v-8h5m42 2v-8h5"/>
     <path d="M51 44q23 6 46-3 23 4 47-6" strokeWidth=".65"/>
     </g>
     <g fill="var(--train)"><path d="M59 50l2-3 5-1 23-1 6 3-36 2z"/><rect x="48" y="47" width="10" height="4" rx="1" transform="rotate(-4 48 47)"/></g>
     <path d="M0 66q23-10 62 4T125 73Q175 60 200 59V102H0" fill="var(--frame)"/>
     <path d="M-3 71q28-10 69 2t88-2q29-9 49-7" stroke="var(--sketch)" opacity=".42"/>
     <path d="M48 23q4-2 7 1 3-4 7-3m10-8q3-1 5 1 2-3 5-2" stroke="var(--sketch)" strokeLinecap="round"/>
     </svg>
  );
}

function SyncIndicator({ collapsed }: { collapsed: boolean }) {
  const navigate = useNavigate();
  const status = useSyncStatus();
  const classification = useSyncClassification();
  // describeSyncStatus reads i18n directly; subscribe so a language
  // switch re-renders the label.
  useTranslation();
  const { dot, label, tone, hoverTitle } = describeSyncStatus(
    status,
    classification,
  );
  return (
    <button
      type="button"
      onClick={() => navigate('/settings/sync')}
      aria-label={label}
      title={hoverTitle ?? (collapsed ? label : undefined)}
      className={clsx(
        'flex h-7 items-center rounded-sm text-ink-secondary transition hover:bg-surface-1 hover:text-ink-primary',
        collapsed ? 'w-7 justify-center' : 'min-w-0 gap-2 px-3',
      )}
    >
      <span
        aria-hidden
        className={clsx(
          'inline-block h-[7px] w-[7px] shrink-0 rounded-full',
          dot,
          tone === 'syncing' && 'animate-pulse',
        )}
      />
      {!collapsed && <span className="truncate text-[11.5px]">{label}</span>}
    </button>
  );
}

function describeSyncStatus(
  status: ReturnType<typeof useSyncStatus>,
  classification: SyncStatusClassification,
): {
  dot: string;
  label: string;
  tone: 'idle' | 'syncing' | 'warn' | 'ok';
  /** Native browser tooltip text · plain language explanation that
   *  goes deeper than the short uppercase label. ERD §7.10.5 says
   *  duration belongs in the hover, not the main label. */
  hoverTitle?: string;
} {
  if (!status.connected) {
    return { dot: 'bg-ink-tertiary/40', label: i18n.t('shell:nav.local'), tone: 'idle' };
  }
  if (status.phase.kind === 'syncing') {
    return { dot: 'bg-ink-secondary', label: i18n.t('common:nav.sync.syncing'), tone: 'syncing' };
  }
  if (status.phase.kind === 'offline') {
    return { dot: 'bg-warn/70', label: i18n.t('common:nav.sync.offline'), tone: 'warn' };
  }
  // ERD §7.10.5 v0.12.7 — two-axis classification (#4–#8). The old
  // "同步断开" (driven purely by time-since-push) is retired into
  // honest, failure-specific states; an idle-but-consistent device now
  // correctly reads "已同步" instead of false-alarming "断开".
  switch (classification.kind) {
    case 'push-failure':
      // #4 — your changes can't get up. The high-stakes one; duration
      // ladder lives in the hover (§7.10.5 "duration in hover, not label").
      return {
        dot: 'bg-warn',
        label: i18n.t('common:nav.sync.pushFailing', { count: classification.count }),
        tone: 'warn',
        hoverTitle: i18n.t('common:nav.sync.pushFailingHover', {
          duration: formatPushFailingFor(classification.durationMs),
        }),
      };
    case 'pull-failure':
      // #5 — can't reach the cloud to confirm we're current.
      return {
        dot: 'bg-warn',
        label: i18n.t('common:nav.sync.pullFailing'),
        tone: 'warn',
        hoverTitle: i18n.t('common:nav.sync.pullFailingHover', {
          duration: formatPullFailingFor(classification.durationMs),
        }),
      };
    case 'queued':
      // #6 — changes queued, not failing. Transient.
      return {
        dot: 'bg-warn/70',
        label: i18n.t('common:nav.sync.queued', { count: classification.count }),
        tone: 'warn',
      };
    case 'synced': {
      // #7 — honest "已同步". Hover spells out recency so currency is
      // visible (we never pretend to be millisecond-live).
      const anchor =
        classification.lastSuccessPullIso ?? getLastSuccessAt('push');
      return {
        dot: 'bg-ink-secondary/70',
        label: i18n.t('common:nav.sync.synced'),
        tone: 'ok',
        ...(anchor && {
          hoverTitle: i18n.t('common:nav.sync.lastConfirmed', { ago: formatAgo(anchor) }),
        }),
      };
    }
    case 'checking':
      // #8 — nothing pending, nothing failing, currency not yet
      // confirmed this session (just relaunched / first sync pending).
      // Non-alarming on purpose.
      return { dot: 'bg-ink-tertiary/40', label: i18n.t('common:nav.sync.checking'), tone: 'idle' };
  }
}

// ---------- brand ----------

function DayRailMark() {
  // viewBox 28×28, content vertically centered on y=14 (the midline).
  // Baseline of the horizon sits at y=18; curves peak at y=10.
  return (
    <svg
      width={32}
      height={32}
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
