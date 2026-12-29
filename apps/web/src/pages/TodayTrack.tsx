import { useHolidayDataset } from '@/lib/holidayUpdates';
import { useScheduleTasks } from '@/lib/useScheduleTasks';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { clsx } from 'clsx';
import { MoreHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  railAtDate,
  resolveEnabledHolidayRegions,
  selectCheckinQueue,
  selectExternalEventsOn,
  selectTodayTimeline,
  toIsoDate,
  useStore,
  type ExternalEvent,
  type RailBoundTaskRow,
  type SlotEntry,
  type Task,
  type TimelineRow,
} from '@dayrail/core';
import { EmptyTemplatesHint } from '@/components/EmptyTemplatesHint';
import { ExternalEventChip } from '@/components/ExternalEventChip';
import {
  CheckInStrip,
  type CheckInAction,
  type CheckInEntry,
} from '@/components/CheckInStrip';
import { RailCard, type TimelineTask } from '@/components/RailCard';
import { ReasonToast } from '@/components/ReasonToast';
import { ReflectionCard } from '@/components/ReflectionCard';
import { TaskDetailDrawer } from './Tasks';
import {
  latestTagsForTask,
  useReasonToast,
} from '@/components/useReasonToast';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/primitives/DropdownMenu';
import type { RailColor } from '@/data/sample';
import { currentLanguage, useIntlLocale } from '@/i18n';
import { formatDate } from '@/i18n/format';

// Page layout — ERD A/B/C decisions:
//   • left sidebar nav (provided by App.tsx)
//   • simple `NOW` header, Mono date subtitle
//   • §5.6 check-in strip at top when queue is non-empty
//   • single vertical timeline of Rail cards — each card shows its
//     own per-task rows with independent actions (v0.4 multi-task)

const ONLY_WITH_TASKS_STORAGE_KEY = 'dayrail.todayTrack.onlyWithTasks';

export function TodayTrack() {
  const { t } = useTranslation('today');
  const now = useLiveNow();
  const today = toIsoDate(now.asDate);

  const rails = useStore((s) => s.rails);
  const railRevisions = useStore((s) => s.railRevisions);
  const railTombstones = useStore((s) => s.railTombstones);
  const tasks = useScheduleTasks();
  const taskOccurrences = useStore((s) => s.taskOccurrences);
  const lines = useStore((s) => s.lines);
  const templates = useStore((s) => s.templates);
  const calendarRules = useStore((s) => s.calendarRules);
  const calendarRuleRevisions = useStore((s) => s.calendarRuleRevisions);
  const calendarRuleTombstones = useStore((s) => s.calendarRuleTombstones);
  const shifts = useStore((s) => s.shifts);
  const updateTask = useStore((s) => s.updateTask);
  const userDayNotes = useStore((s) => s.userDayNotes);
  const userProfile = useStore((s) => s.userProfile);
  const enabledHolidayRegions = useMemo(
    () => resolveEnabledHolidayRegions(userProfile),
    [userProfile],
  );
  useIntlLocale(); // re-render on a language switch
  const uiLanguage = currentLanguage();
  const holidays = useHolidayDataset();
  const externalEvents = useMemo(
    () =>
      selectExternalEventsOn(today, {
        enabledHolidayRegions,
        userDayNotes,
        uiLocale: uiLanguage,
      }),
    [today, enabledHolidayRegions, userDayNotes, uiLanguage, holidays],
  );

  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  // "仅显示 Task" filter · default off · persisted to localStorage so
  // the choice survives reloads. When on, rails with zero tasks today
  // are hidden from the timeline. The check-in strip and PageHeader
  // are unaffected — only the per-rail timeline cards filter.
  const [onlyWithTasks, setOnlyWithTasks] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(ONLY_WITH_TASKS_STORAGE_KEY) === '1';
  });
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(
      ONLY_WITH_TASKS_STORAGE_KEY,
      onlyWithTasks ? '1' : '0',
    );
  }, [onlyWithTasks]);

  const { toast, fire, handleAddTag, handleUndo, handleClose } = useReasonToast(
    'check-in-strip',
  );

  const handleCheckin = useCallback(
    (entry: CheckInEntry, action: CheckInAction) => {
      // §10.6 — occurrence rows carry their occurrenceId so the write
      // (and its toast undo) lands on the occurrence, not the parent.
      fire({
        taskId: entry.taskId,
        ...(entry.occurrenceId !== undefined && {
          occurrenceId: entry.occurrenceId,
        }),
        railId: entry.railId,
        displayName: entry.railName,
        action,
      });
    },
    [fire],
  );

  const timelineRows = useMemo<TimelineRow[]>(
    () =>
      selectTodayTimeline(
        {
          rails,
          railRevisions,
          railTombstones,
          tasks,
          taskOccurrences,
          templates,
          calendarRules,
          calendarRuleRevisions,
          calendarRuleTombstones,
          userProfile,
          userDayNotes,
        },
        today,
      ),
    [
      rails,
      railRevisions,
      railTombstones,
      tasks,
      taskOccurrences,
      templates,
      calendarRules,
      calendarRuleRevisions,
      calendarRuleTombstones,
      userProfile,
      userDayNotes,
      holidays,
      today,
    ],
  );

  // Per-row UI state. Each entry on every rail gets its own row — for
  // occurrence-managed Tasks one row per occurrence, for pre-adoption
  // Tasks one row per Task. `state` is derived from the entry's
  // effective status (occurrence.status when present, else task.status)
  // plus the rail's time window (past-ended pending → unmarked).
  const timelineCards = useMemo(
    () =>
      timelineRows.map((row) => ({
        rail: row.rail,
        isCurrent: isCurrentWindow(
          row.plannedStart,
          row.plannedEnd,
          now.asDate,
        ),
        start: row.plannedStart.slice(11, 16) || '00:00',
        end: row.plannedEnd.slice(11, 16) || '00:00',
        tasks: row.entries.map<TimelineTask>((e) =>
          entryToTimelineTask(e, row, now.asDate, shifts),
        ),
      })),
    [timelineRows, now.asDate, shifts],
  );

  const reopenTaskOccurrence = useStore((s) => s.reopenTaskOccurrence);

  // RailCard's row id is the occurrence id when the row represents an
  // occurrence; otherwise it's the Task id. Resolve either way before
  // dispatching, so the action lands on the correct entity.
  const handleTaskAction = useCallback(
    (rowId: string, action: CheckInAction) => {
      const occ = taskOccurrences[rowId];
      if (occ) {
        const task = tasks[occ.taskId];
        if (!task) return;
        const railRev = occ.slot
          ? railAtDate(
              { railRevisions, railTombstones },
              occ.slot.railId,
              occ.slot.date,
            )
          : undefined;
        // §10.6 — fire() owns the occurrence write AND its toast undo.
        // (The old path wrote the occurrence directly, then fired
        // without occurrenceId, which double-wrote the PARENT task's
        // status and registered an undo that only restored the parent.
        // 'defer' is a documented noop on occurrences — fire() shows
        // the toast without any status write.)
        fire({
          taskId: task.id,
          occurrenceId: occ.id,
          ...(railRev && { railId: railRev.railId }),
          displayName: occ.label?.trim() || task.title || railRev?.name || '',
          action,
        });
        return;
      }
      const task = tasks[rowId];
      if (!task) return;
      const railRev = task.slot
        ? railAtDate(
            { railRevisions, railTombstones },
            task.slot.railId,
            task.slot.date,
          )
        : undefined;
      fire({
        taskId: rowId,
        ...(railRev && { railId: railRev.railId }),
        displayName: railRev?.name ?? task.title,
        action,
      });
    },
    [
      tasks,
      taskOccurrences,
      railRevisions,
      railTombstones,
      fire,
    ],
  );

  // Settled row → pending. Routes to the right entity; for occurrences
  // calls reopenTaskOccurrence, for legacy Tasks resets task.status.
  const handleTaskUndo = useCallback(
    (rowId: string) => {
      const occ = taskOccurrences[rowId];
      if (occ) {
        if (occ.status === 'done' || occ.status === 'archived') {
          void reopenTaskOccurrence(occ.id);
        }
        return;
      }
      const task = tasks[rowId];
      if (!task) return;
      if (
        task.status !== 'done' &&
        task.status !== 'deferred' &&
        task.status !== 'archived' &&
        task.status !== 'pending'
      ) {
        return;
      }
      void updateTask(rowId, {
        status: 'pending',
        doneAt: undefined,
        deferredAt: undefined,
        archivedAt: undefined,
      });
    },
    [tasks, taskOccurrences, updateTask, reopenTaskOccurrence],
  );

  const checkinQueue = useMemo<CheckInEntry[]>(
    () =>
      selectCheckinQueue(
        { tasks, taskOccurrences, railRevisions, railTombstones },
        now.asDate,
      ).map((row) => carriedRowToCheckInEntry(row)),
    [tasks, taskOccurrences, railRevisions, railTombstones, now.asDate],
  );

  // Reset today: sweep every Task carrying a today-slot and push it
  // back to `pending` (done/deferred/archived alike). Useful after a
  // bulk mis-tag.
  const handleResetDay = useCallback(() => {
    const todaysTasks = Object.values(tasks).filter(
      (task) =>
        task.slot?.date === today &&
        task.status !== 'pending' &&
        task.status !== 'deleted',
    );
    if (todaysTasks.length === 0) {
      window.alert(t('reset.nothingToReset'));
      return;
    }
    const msg = t('reset.confirm', { count: todaysTasks.length });
    if (!window.confirm(msg)) return;
    for (const task of todaysTasks) {
      void updateTask(task.id, {
        status: 'pending',
        doneAt: undefined,
        deferredAt: undefined,
        archivedAt: undefined,
      });
    }
  }, [tasks, today, updateTask, t]);

  // Empty-templates branch — fresh install, no Drive snapshot pulled
  // yet, no manual template creation. Replaces the v0.7-era sample
  // seed (boot.ts comment dated 2026-05-08). Skip the check-in strip
  // and the timeline; still render the reflection card so the day's
  // free-text surface is available regardless of template state.
  const noTemplates = Object.keys(templates).length === 0;

  return (
    <div className="flex w-full max-w-[780px] flex-col gap-8 py-10 pl-10 pr-10 lg:pl-14 xl:pl-20">
      <PageHeader
        now={now}
        externalEvents={externalEvents}
        onResetDay={handleResetDay}
      />
      {noTemplates ? (
        <EmptyTemplatesHint />
      ) : (
        <>
          <CheckInStrip queue={checkinQueue} onAction={handleCheckin} />
          <Timeline
            cards={timelineCards}
            onlyWithTasks={onlyWithTasks}
            onToggleOnlyWithTasks={() => setOnlyWithTasks((v) => !v)}
            onTaskAction={handleTaskAction}
            onTaskUndo={handleTaskUndo}
            onTaskOpenDetail={(rowId) => {
              // If the row id is an occurrence id, open its parent
              // Task detail drawer (occurrences live inside the Task
              // drawer per ERD §10.6).
              const occ = taskOccurrences[rowId];
              setDetailTaskId(occ ? occ.taskId : rowId);
            }}
          />
        </>
      )}
      <ReflectionCard date={today} />
      <Footnote />
      <ReasonToast
        state={toast}
        onAddTag={handleAddTag}
        onUndo={handleUndo}
        onClose={handleClose}
      />

      {detailTaskId && tasks[detailTaskId] && (
        <TaskDetailDrawer
          task={tasks[detailTaskId]!}
          line={lines[tasks[detailTaskId]!.lineId]}
          onClose={() => setDetailTaskId(null)}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------
// Live-now tick.
// ------------------------------------------------------------------

interface LiveNow {
  hh: number;
  mm: number;
  asDate: Date;
}

function useLiveNow(): LiveNow {
  const [now, setNow] = useState<LiveNow>(() => sample(new Date()));
  useEffect(() => {
    const tick = () => setNow(sample(new Date()));
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

function sample(d: Date): LiveNow {
  return { hh: d.getHours(), mm: d.getMinutes(), asDate: d };
}

// ------------------------------------------------------------------
// Domain → display adapters.
// ------------------------------------------------------------------

function carriedRowToCheckInEntry(row: RailBoundTaskRow): CheckInEntry {
  // §10.6 — occurrence rows keep their occurrenceId so the ✓ / 归档
  // actions land on the occurrence (dropping it here was the old bug:
  // the strip only passed taskId and the parent task got written).
  // Title prefers the occurrence label per the `occurrence.label ??
  // task.title` render convention.
  return {
    taskId: row.task.id,
    ...(row.occurrence !== undefined && { occurrenceId: row.occurrence.id }),
    railId: row.rail.id,
    railName: row.rail.name,
    taskTitle: row.occurrence?.label?.trim() || row.task.title,
    ...(row.rail.subtitle && { subtitle: row.rail.subtitle }),
    color: row.rail.color as CheckInEntry['color'],
    start: row.plannedStart.slice(11, 16) || '00:00',
    end: row.plannedEnd.slice(11, 16) || '00:00',
  };
}

function isCurrentWindow(
  plannedStart: string,
  plannedEnd: string,
  now: Date,
): boolean {
  const startMs = Date.parse(plannedStart);
  const endMs = Date.parse(plannedEnd);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return false;
  const nowMs = now.getTime();
  return startMs <= nowMs && nowMs <= endMs;
}

/** ERD §10.6 v0.11 — derive a TimelineTask UI shape from a slot
 *  entry. When the entry carries an occurrence, title falls back
 *  through `occurrence.label ?? task.title`, status comes from the
 *  occurrence, and `milestonePercent` reads `occurrence.percent`
 *  (otherwise the legacy task-level fields apply). The row id is the
 *  occurrence id when present so action callbacks can route to
 *  occurrence-level APIs; the parent Task id is captured separately
 *  on `occurrenceId`/`taskId` mapping by the caller. */
function entryToTimelineTask(
  entry: SlotEntry,
  row: TimelineRow,
  now: Date,
  shifts: ReturnType<typeof useStore.getState>['shifts'],
): TimelineTask {
  const { task, occurrence } = entry;
  const subItems = task.subItems ?? [];
  // Effective status: occurrence drives if present, else task.
  const effectiveStatus: 'pending' | 'in-progress' | 'done' | 'deferred' | 'archived' =
    occurrence
      ? occurrence.status === 'done'
        ? 'done'
        : occurrence.status === 'archived'
          ? 'archived'
          : 'pending'
      : task.status === 'done'
        ? 'done'
        : task.status === 'deferred'
          ? 'deferred'
          : task.status === 'archived'
            ? 'archived'
            : 'pending';

  let state: TimelineTask['state'];
  if (effectiveStatus === 'done') state = 'done';
  else if (effectiveStatus === 'deferred') state = 'deferred';
  else if (effectiveStatus === 'archived') state = 'archived';
  else {
    const endMs = Date.parse(row.plannedEnd);
    if (!Number.isNaN(endMs) && endMs < now.getTime()) state = 'unmarked';
    else state = 'pending';
  }

  const tags = latestTagsForTask(task.id, shifts);
  // ERD §10.6 v0.12.2 — occurrence rows show ONLY their own note (no
  // fallback to task.note); legacy non-occurrence rows keep task.note.
  const trimmedNote = (occurrence ? occurrence.note : task.note)?.trim() ?? '';
  const labelTrimmed = occurrence?.label?.trim() ?? '';
  const hasDistinctLabel =
    labelTrimmed.length > 0 && labelTrimmed !== task.title;
  const title = hasDistinctLabel ? labelTrimmed : task.title;
  // Surface parent Task title as a subtitle when the occurrence label
  // is meaningfully different — keeps "调查价格" pills tied back to
  // their "组装电脑" origin (ERD §10.6).
  const parentTitle = hasDistinctLabel ? task.title : undefined;
  const milestone = occurrence?.percent ?? task.milestonePercent;
  // For occurrence rows the "subItems" badge would double-count what's
  // already implied by the per-occurrence row layout; only show on
  // pre-adoption Task rows where it still carries information.
  const subItemsDone = occurrence ? 0 : subItems.filter((s) => s.done).length;
  const subItemsTotal = occurrence ? 0 : subItems.length;

  return {
    id: occurrence?.id ?? task.id,
    title,
    ...(parentTitle !== undefined && { parentTitle }),
    state,
    hasNote: trimmedNote.length > 0,
    ...(trimmedNote.length > 0 && { note: trimmedNote }),
    subItemsDone,
    subItemsTotal,
    ...(milestone != null && { milestonePercent: milestone }),
    isAutoTask: task.source === 'auto-habit',
    ...(occurrence !== undefined && { occurrenceId: occurrence.id }),
    ...(tags.length > 0 && { tags }),
  };
}

// ------------------------------------------------------------------
// Presentational chrome.
// ------------------------------------------------------------------

function PageHeader({
  now,
  externalEvents,
  onResetDay,
}: {
  now: LiveNow;
  externalEvents: ExternalEvent[];
  onResetDay: () => void;
}) {
  const locale = useIntlLocale();
  const time = `${pad(now.hh)}:${pad(now.mm)}`;
  const dateStr = formatDate(now.asDate, { day: '2-digit', month: 'short', year: 'numeric' }, locale);
  const weekday = formatDate(now.asDate, { weekday: 'short' }, locale);
  return (
    <header className="flex items-end justify-between gap-6 pt-2">
      <div className="flex flex-col gap-2">
        <span className="font-mono text-xs uppercase tracking-widest text-ink-tertiary">
          Now
        </span>
        <div className="flex items-baseline gap-4">
          <h1 className="font-mono text-3xl text-ink-primary tabular-nums">
            {time}
          </h1>
          <span className="font-mono text-sm text-ink-secondary tabular-nums">
            {weekday} · {dateStr}
          </span>
        </div>
        {/* ERD §14 — today's external events (holidays + user notes).
            Renders below the date so the day's "what's special"
            doesn't compete with the time/date for the eye. */}
        {externalEvents.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {externalEvents.map((ev, i) => (
              <ExternalEventChip
                key={`${ev.sourceId}-${i}`}
                event={ev}
                shape="badge"
              />
            ))}
          </div>
        )}
      </div>
      <div className="flex items-end gap-3">
        <DayProgressBar hh={now.hh} mm={now.mm} />
        <TodayMenu onResetDay={onResetDay} />
      </div>
    </header>
  );
}

function TodayMenu({ onResetDay }: { onResetDay: () => void }) {
  const { t } = useTranslation('today');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Today actions"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-tertiary transition hover:bg-surface-2 hover:text-ink-primary"
        >
          <MoreHorizontal className="h-4 w-4" strokeWidth={1.8} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="w-[200px]">
        <DropdownMenuItem onSelect={onResetDay}>
          {t('menu.resetDay')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A slim Mono-labelled progress slice — the day as a ruler.
 *  Treat this as a navigation echo, not a task-completion bar. */
function DayProgressBar({ hh, mm }: { hh: number; mm: number }) {
  const dayStartMin = 6 * 60;
  const dayEndMin = 24 * 60;
  const nowMin = hh * 60 + mm;
  const pct = Math.max(
    0,
    Math.min(100, ((nowMin - dayStartMin) / (dayEndMin - dayStartMin)) * 100),
  );
  return (
    <div className="flex flex-col items-end gap-1">
      <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
        Day · 06 → 24
      </span>
      <div className="relative h-[3px] w-[180px] overflow-hidden bg-surface-2">
        <div
          className="absolute inset-y-0 left-0 bg-ink-secondary/70 transition-[width] duration-500"
          style={{ width: `${pct}%` }}
        />
        <div
          className="absolute -top-[3px] h-[9px] w-[1.5px] bg-cta transition-[left] duration-500"
          style={{ left: `calc(${pct}% - 0.75px)` }}
        />
      </div>
    </div>
  );
}

interface TimelineCard {
  rail: TimelineRow['rail'];
  isCurrent: boolean;
  start: string;
  end: string;
  tasks: TimelineTask[];
}

function Timeline({
  cards,
  onlyWithTasks,
  onToggleOnlyWithTasks,
  onTaskAction,
  onTaskUndo,
  onTaskOpenDetail,
}: {
  cards: TimelineCard[];
  onlyWithTasks: boolean;
  onToggleOnlyWithTasks: () => void;
  onTaskAction: (taskId: string, action: CheckInAction) => void;
  onTaskUndo: (taskId: string) => void;
  onTaskOpenDetail: (taskId: string) => void;
}) {
  const { t } = useTranslation('today');
  const visibleCards = onlyWithTasks
    ? cards.filter((c) => c.tasks.length > 0)
    : cards;
  // Count label adapts when filtering: "M / N rails" makes it clear
  // some rails are hidden, vs the flat "N rails" when filter is off.
  const countLabel =
    onlyWithTasks && visibleCards.length !== cards.length
      ? `${visibleCards.length} / ${cards.length} rails`
      : `${cards.length} rails`;
  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between">
        <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
          Today
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleOnlyWithTasks}
            aria-pressed={onlyWithTasks}
            title={
              onlyWithTasks
                ? t('timeline.showAllHint')
                : t('timeline.onlyWithTasksHint')
            }
            className={clsx(
              'rounded-sm px-2 py-0.5 font-mono text-2xs uppercase tracking-widest transition',
              onlyWithTasks
                ? 'bg-cta text-cta-foreground'
                : 'bg-surface-1 text-ink-tertiary hover:bg-surface-2 hover:text-ink-secondary',
            )}
          >
            {t('timeline.onlyWithTasks')}
          </button>
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            {countLabel}
          </span>
        </div>
      </div>
      {visibleCards.length === 0 ? (
        <p className="text-sm text-ink-tertiary">
          {onlyWithTasks && cards.length > 0
            ? t('timeline.emptyFiltered')
            : t('timeline.empty')}
        </p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {visibleCards.map((c) => (
            <li key={c.rail.id}>
              <RailCard
                rail={{
                  id: c.rail.id,
                  name: c.rail.name,
                  ...(c.rail.subtitle && { subtitle: c.rail.subtitle }),
                  color: c.rail.color as RailColor,
                  start: c.start,
                  end: c.end,
                }}
                isCurrent={c.isCurrent}
                tasks={c.tasks}
                onTaskAction={onTaskAction}
                onTaskUndo={onTaskUndo}
                onTaskOpenDetail={onTaskOpenDetail}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Footnote() {
  return (
    <footer className="mt-4 flex justify-between font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
      <span>DayRail · v0.2</span>
    </footer>
  );
}

function pad(n: number) {
  return n.toString().padStart(2, '0');
}
