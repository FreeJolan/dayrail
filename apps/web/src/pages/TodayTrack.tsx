import { useHolidayDataset } from '@/lib/holidayUpdates';
import { useScheduleTasks } from '@/lib/useScheduleTasks';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { clsx } from 'clsx';
import { useDndContext, useDroppable } from '@dnd-kit/core';
import { TodayDropFeedback } from '@/components/TodayDropFeedback';
import { MoreHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  railAtDate,
  resolveEnabledHolidayRegions,
  selectActiveTemplateKey,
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
import { formatDate, formatNumber } from '@/i18n/format';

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

  const activeTemplate = selectActiveTemplateKey({
    templates, calendarRules, calendarRuleRevisions, calendarRuleTombstones, userProfile, userDayNotes,
  }, today);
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
        isPast: Date.parse(row.plannedEnd) < now.asDate.getTime(),
        acceptsDrop: row.rail.templateKey === activeTemplate,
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
    [timelineRows, activeTemplate, now.asDate, shifts],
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
    <div className="mx-auto flex w-full max-w-[940px] flex-col gap-6 px-5 pb-12 pt-7 min-[1120px]:px-9 min-[1440px]:px-12">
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
            date={today}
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
      <TodayDropFeedback />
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
  const time = formatDate(now.asDate, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, locale);
  const dateStr = formatDate(now.asDate, { weekday: 'long', month: 'long', day: 'numeric' }, locale);
  return (
    <header className="flex items-center justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-baseline gap-x-4">
          <h1 className="text-[34px] font-semibold leading-tight tracking-tight tabular-nums">
            {time}
          </h1>
          <span className="text-sm text-ink-secondary">{dateStr}</span>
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
      <div className="flex items-center gap-4">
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
          aria-label={t('planning.menu')}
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

/** Half-hour ticks with a marker for the local time. */
function DayProgressBar({ hh, mm }: { hh: number; mm: number }) {
  const { t } = useTranslation('today');
  const elapsed = hh * 60 + mm;
  const position = (elapsed / 1440) * 100 + '%';
  return (
    <div role="progressbar" aria-label={t('planning.elapsed')} aria-valuenow={elapsed} aria-valuemax={1440}
      className="relative hidden h-6 w-[160px] items-center min-[940px]:flex min-[1280px]:w-[200px]">
      <div className="flex w-full items-center justify-between">
        {Array.from({ length: 49 }, (_, i) => (
          <span key={i} className={clsx('w-px', i % 6 === 0 ? 'h-4' : 'h-2',
            i * 30 <= elapsed ? 'bg-cta/65' : 'bg-hairline/60')} />
        ))}
      </div>
      <span className="absolute h-5 w-[2px] bg-cta" style={{ left: position }}>
        <span className="absolute -left-0.5 -top-0.5 size-1.5 rounded-full bg-cta" />
      </span>
    </div>
  );
}

interface TimelineCard {
  rail: TimelineRow['rail'];
  isCurrent: boolean;
  isPast: boolean;
  acceptsDrop: boolean;
  start: string;
  end: string;
  tasks: TimelineTask[];
}

function Timeline({
  date,
  cards,
  onlyWithTasks,
  onToggleOnlyWithTasks,
  onTaskAction,
  onTaskUndo,
  onTaskOpenDetail,
}: {
  date: string;
  cards: TimelineCard[];
  onlyWithTasks: boolean;
  onToggleOnlyWithTasks: () => void;
  onTaskAction: (taskId: string, action: CheckInAction) => void;
  onTaskUndo: (taskId: string) => void;
  onTaskOpenDetail: (taskId: string) => void;
}) {
  const { t } = useTranslation('today');
  const [hidePast, setHidePast] = useState(false);
  const dragging = useDndContext().active?.data.current?.source === 'backlog';
  const visibleCards = cards.filter((c) =>
    (dragging && c.acceptsDrop) || ((!onlyWithTasks || c.tasks.length) && (!hidePast || !c.isPast)),
  );
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-baseline gap-2 text-lg font-semibold">
          {t('planning.title')}
          <span className="text-xs font-normal tabular-nums text-ink-tertiary">
            {formatNumber(visibleCards.length)} / {formatNumber(cards.length)}
          </span>
        </h2>
        <div className="flex items-center gap-2">
          {cards.some((card) => card.isPast) && (
            <button type="button" aria-pressed={hidePast} onClick={() => setHidePast(!hidePast)}
              className="rounded-sm px-2 py-1 text-xs text-ink-secondary hover:bg-surface-1">
              {t(hidePast ? 'planning.showPast' : 'planning.hidePast')}
            </button>
          )}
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
              'rounded-sm px-2.5 py-1 text-xs transition',
              onlyWithTasks
                ? 'bg-cta-soft font-medium text-cta'
                : 'bg-surface-1 text-ink-tertiary hover:bg-surface-2 hover:text-ink-secondary',
            )}
          >
            {t('timeline.onlyWithTasks')}
          </button>
        </div>
      </div>
      {visibleCards.length === 0 ? (
        <p className="text-sm text-ink-tertiary">
          {cards.length ? t('timeline.emptyFiltered') : t('timeline.empty')}
        </p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {visibleCards.map((c) => (
            <TimeSlot key={c.rail.id} card={c} date={date} dragging={dragging}>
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
            </TimeSlot>
          ))}
        </ul>
      )}
    </section>
  );
}

function TimeSlot({ card, date, dragging, children }: {
  card: TimelineCard;
  date: string;
  dragging: boolean;
  children: React.ReactNode;
}) {
  const { t } = useTranslation('today');
  const { setNodeRef, isOver } = useDroppable({
    id: 'today:' + date + ':' + card.rail.id,
    data: { type: 'today', date, railId: card.rail.id },
    disabled: !card.acceptsDrop,
  });
  return (
    <li ref={setNodeRef} className="flex gap-3">
      <div className={clsx('flex w-12 shrink-0 flex-col items-end gap-0.5 pt-3 font-mono text-xs tabular-nums',
        card.isCurrent ? 'font-semibold text-cta' : 'text-ink-secondary')}>
        <time>{card.start}</time>
        <time className="text-[11px] font-normal text-ink-tertiary">{card.end}</time>
      </div>
      <div className={clsx('relative min-w-0 flex-1 rounded-[8px]',
        dragging && !card.acceptsDrop && 'opacity-50',
        isOver && 'ring-2 ring-cta ring-offset-2 ring-offset-surface-0')}>
        {children}
        {isOver && (
          <span className="pointer-events-none absolute right-2 top-2 rounded-sm bg-cta px-2 py-1 text-xs text-cta-foreground">
            {t(card.isPast ? 'drop.past' : 'drop.append')}
          </span>
        )}
      </div>
    </li>
  );
}
