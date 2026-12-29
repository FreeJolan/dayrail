import { useHolidayDataset } from '@/lib/holidayUpdates';
import { useScheduleTasks } from '@/lib/useScheduleTasks';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
} from 'lucide-react';
import {
  INBOX_LINE_ID,
  materializeAutoTasksForCycle,
  railAtDate,
  resolveEnabledHolidayRegions,
  selectExternalEventsOn,
  useStore,
  type EditSession,
  type ExternalEvent,
} from '@dayrail/core';
import type { TemplateKey } from '@/data/sampleTemplate';
import { CycleSummaryStrip } from '@/components/CycleSummaryStrip';
import { currentCycleEditSessionRef } from '@/lib/dndContext';
import { EmptyTemplatesHint } from '@/components/EmptyTemplatesHint';
import {
  CycleSection,
  type TemplateChoice,
} from '@/components/CycleSection';
import { EditSessionIndicator } from '@/components/EditSessionIndicator';
import { ReasonToast } from '@/components/ReasonToast';
import { useReasonToast } from '@/components/useReasonToast';
import { TaskDetailDrawer } from './Tasks';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/primitives/Popover';
import { clsx } from 'clsx';
import type { CycleDay, CycleSlot } from '@/data/sampleCycle';
import type { RailColor } from '@/data/sample';
import { useIme } from '@/lib/ime';
import { currentLanguage, useIntlLocale } from '@/i18n';
import { lineDisplayName } from '@/i18n/lineName';
import {
  deriveCycleFromStore,
  startOfWeekMonday,
  toIsoDate,
} from './cycleFromStore';
import {
  cycleLabel,
  cycleRangeLabel,
  enumerateCycles,
} from './cycleNotation';
import {
  planningCycleFor,
  type PlanningCycleContext,
} from '@/lib/planningContext';

// ERD §5.3 Cycle View, v0.3 with a real Edit Session (§5.3.1).
// Every mutation from this page (drag-drop, template override, slot
// clear, quick-create, mark-done) is tagged with the view's sessionId
// so "⤺ 撤销本次编辑" rolls back the whole batch in one step.

export function CycleView({
  onPlanningCycleChange,
}: {
  onPlanningCycleChange?: (context: PlanningCycleContext) => void;
}) {
  const navigate = useNavigate();
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  // Drag-drop dispatched from App-level DndContext (see App.tsx);
  // CycleSection cells use useDroppable/SortableContext directly.
  // No view-level drag state needed — dnd-kit's `over` is the single
  // source of truth for "what's being hovered" and clears itself on
  // gesture end via pointer-event semantics.

  const templates = useStore((s) => s.templates);
  const rails = useStore((s) => s.rails);
  const railRevisions = useStore((s) => s.railRevisions);
  const railTombstones = useStore((s) => s.railTombstones);
  const tasks = useScheduleTasks();
  // Hoisted up for `deriveCycleFromStore` (occurrence-aware slot
  // summaries per ERD §10.6 v0.11). Other taskOccurrence-related
  // store subscriptions live near the handlers further below.
  const taskOccurrencesMap = useStore((s) => s.taskOccurrences);
  const lines = useStore((s) => s.lines);
  const calendarRules = useStore((s) => s.calendarRules);
  const calendarRuleRevisions = useStore((s) => s.calendarRuleRevisions);
  const calendarRuleTombstones = useStore((s) => s.calendarRuleTombstones);
  const unscheduleTask = useStore((s) => s.unscheduleTask);
  const overrideCycleDay = useStore((s) => s.overrideCycleDay);
  const clearCycleDayOverride = useStore((s) => s.clearCycleDayOverride);
  const createTask = useStore((s) => s.createTask);
  const updateTask = useStore((s) => s.updateTask);
  const archiveTask = useStore((s) => s.archiveTask);
  const deleteTask = useStore((s) => s.deleteTask);
  const openEditSession = useStore((s) => s.openEditSession);
  const closeEditSession = useStore((s) => s.closeEditSession);
  const undoEditSessionAction = useStore((s) => s.undoEditSession);
  const storedCycles = useStore((s) => s.cycles);
  const upsertCycle = useStore((s) => s.upsertCycle);
  const removeCycle = useStore((s) => s.removeCycle);
  const reflections = useStore((s) => s.reflections);
  const userDayNotes = useStore((s) => s.userDayNotes);
  const userProfile = useStore((s) => s.userProfile);

  // --- session bookkeeping (ERD §5.3.1) ---
  const [sessionId, setSessionId] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    let openedId: string | null = null;
    openEditSession('cycle-planner').then((s: EditSession) => {
      if (cancelled) {
        void closeEditSession(s.id);
        return;
      }
      openedId = s.id;
      setSessionId(s.id);
    });
    return () => {
      cancelled = true;
      if (openedId) void closeEditSession(openedId);
    };
  }, [openEditSession, closeEditSession]);
  // Surface sessionId to App-level drag-end handler (dnd-kit migration).
  // Drag drop in CycleView dispatches from App.tsx (because BacklogDrawer
  // pills also live there and must share the same DndContext); this ref
  // is how the App-level handler tags the resulting mutation as part
  // of this view's edit session.
  useEffect(() => {
    currentCycleEditSessionRef.current = sessionId;
    return () => {
      currentCycleEditSessionRef.current = null;
    };
  }, [sessionId]);
  const session = useStore((s) =>
    sessionId ? s.sessions[sessionId] : undefined,
  );
  const changeCount = session?.changeCount ?? 0;

  const holidays = useHolidayDataset();
  const weekStart = useMemo(() => startOfWeekMonday(anchorDate), [anchorDate]);
  useEffect(() => {
    onPlanningCycleChange?.(planningCycleFor(weekStart, 'cycle'));
  }, [onPlanningCycleChange, weekStart]);

  // §10.2 trigger point "Cycle View 打开 / 切换 cycle". Materialize the
  // visible Monday-anchored 7-day window so habit auto-tasks appear
  // in the grid. Idempotent — safe to run on every anchor change.
  useEffect(() => {
    const mondayIso = toIsoDate(weekStart);
    void materializeAutoTasksForCycle(mondayIso);
  }, [weekStart, holidays]);

  const { cycle, railsByTemplate, offRailByDate } = useMemo(
    () =>
      deriveCycleFromStore(
        {
          templates,
          rails,
          railRevisions,
          railTombstones,
          tasks,
          taskOccurrences: taskOccurrencesMap,
          lines,
          calendarRules,
          calendarRuleRevisions,
          calendarRuleTombstones,
          userDayNotes,
          userProfile,
        },
        weekStart,
      ),
    [
      templates,
      rails,
      railRevisions,
      railTombstones,
      tasks,
      taskOccurrencesMap,
      lines,
      calendarRules,
      calendarRuleRevisions,
      calendarRuleTombstones,
      userDayNotes,
      userProfile,
      holidays,
      weekStart,
    ],
  );

  const todayISO = toIsoDate(new Date());

  // Set of dates in the visible cycle that already have a reflection.
  // Subscribed as a raw map (per the project's "no fresh array/object
  // from useStore selectors" rule) and reduced via useMemo so the
  // child only re-renders when membership actually changes.
  const reflectedDates = useMemo(() => {
    const set = new Set<string>();
    for (const day of cycle.days) {
      if (reflections[day.date]) set.add(day.date);
    }
    return set;
  }, [cycle.days, reflections]);

  // ERD §14 — pre-compute external events per day in the visible cycle.
  // The render-side DayCellButton just looks up its date in this map.
  useIntlLocale(); // re-render on a language switch
  const uiLanguage = currentLanguage();
  const externalEventsByDate = useMemo(() => {
    const enabledHolidayRegions = resolveEnabledHolidayRegions(userProfile);
    const map: Record<string, ExternalEvent[]> = {};
    for (const day of cycle.days) {
      map[day.date] = selectExternalEventsOn(day.date, {
        enabledHolidayRegions,
        userDayNotes,
        uiLocale: uiLanguage,
      });
    }
    return map;
  }, [cycle.days, userDayNotes, userProfile, uiLanguage]);

  const handleOpenReflection = useCallback(
    (date: string) => {
      navigate(`/review/day/${date}`);
    },
    [navigate],
  );

  const templateChoices = useMemo<TemplateChoice[]>(
    () =>
      Object.values(templates).map((t) => ({
        key: t.key,
        label: t.name,
        color: (t.color ?? 'slate') as RailColor,
      })),
    [templates],
  );

  // Switch the day's template. Tasks scheduled to rails that don't
  // belong to the new template aren't unscheduled — they surface in
  // the Cycle section's Off-rail row, where the user can drag them
  // back onto any rail. The previous confirm-and-unschedule flow was
  // destructive (the task lost its date intent on cancel-and-redo),
  // so we let the rendering layer handle the "no rail to land on"
  // case instead.
  const overrideDay = useCallback(
    (date: string, nextTemplate: TemplateKey) => {
      void overrideCycleDay(date, nextTemplate, sessionId ?? undefined);
    },
    [overrideCycleDay, sessionId],
  );

  const clearOverride = useCallback(
    (date: string) => {
      void clearCycleDayOverride(date, sessionId ?? undefined);
    },
    [clearCycleDayOverride, sessionId],
  );

  // Group days into contiguous runs of the same template. A sequence
  // like A → B → C → A produces four sections (the trailing A is its
  // own section, not folded back into the leading A) — top-to-bottom
  // reading order matches the calendar, which is what users expect
  // when scanning a week.
  const groups = useMemo(() => {
    const sections: { key: string; templateKey: TemplateKey; days: CycleDay[] }[] = [];
    for (const d of cycle.days) {
      const last = sections[sections.length - 1];
      if (last && last.templateKey === d.templateKey) {
        last.days.push(d);
      } else {
        // Section keys must be unique even when a template repeats —
        // anchor on the section's first date to disambiguate.
        sections.push({
          key: `${d.templateKey || 'untemplated'}|${d.date}`,
          templateKey: d.templateKey,
          days: [d],
        });
      }
    }
    return sections;
  }, [cycle]);

  const slotMap = useMemo(() => {
    const m = new Map<string, CycleSlot>();
    for (const s of cycle.slots) m.set(`${s.railId}|${s.date}`, s);
    return m;
  }, [cycle]);

  // Drag-task scheduling (cross-cell drop + intra-slot reorder) is
  // now dispatched from App-level DndContext via handleDragEnd
  // (App.tsx). The handler reads currentCycleEditSessionRef for this
  // view's session ID so the resulting mutations join the same
  // Edit-Session undo chain as everything else in this view.

  // ERD §10.6 v0.11 — CycleCell pills in occurrence-managed mode pass
  // the occurrence id as `rowId`. Detect via the taskOccurrences map
  // (subscribed at the top of this component) and route accordingly.
  // The store actions below handle both branches; the legacy task
  // path stays exactly as before.
  const reopenTaskOccurrence = useStore((s) => s.reopenTaskOccurrence);
  const archiveTaskOccurrence = useStore((s) => s.archiveTaskOccurrence);
  const scheduleTaskOccurrence = useStore((s) => s.scheduleTaskOccurrence);
  const removeTaskOccurrence = useStore((s) => s.removeTaskOccurrence);

  const handleClearSlot = useCallback(
    (rowId: string) => {
      const occ = taskOccurrencesMap[rowId];
      if (occ) {
        void scheduleTaskOccurrence(occ.id, null, sessionId ?? undefined);
        return;
      }
      void unscheduleTask(rowId, sessionId ?? undefined);
    },
    [taskOccurrencesMap, scheduleTaskOccurrence, unscheduleTask, sessionId],
  );

  const { toast, fire, handleAddTag, handleUndo, handleClose } = useReasonToast(
    'pending-queue',
  );

  const handleMarkTaskDone = useCallback(
    (rowId: string) => {
      const occ = taskOccurrencesMap[rowId];
      if (occ) {
        const task = tasks[occ.taskId];
        const railRev = occ.slot
          ? railAtDate(
              { railRevisions, railTombstones },
              occ.slot.railId,
              occ.slot.date,
            )
          : undefined;
        // §10.6 — pass occurrenceId so fire() writes the occurrence and
        // registers an occurrence-level undo. (Completing it directly
        // here and firing without occurrenceId double-wrote the parent
        // task's raw status and made the toast undo a no-op on the pill.)
        fire({
          taskId: occ.taskId,
          occurrenceId: occ.id,
          ...(railRev && { railId: railRev.railId }),
          displayName:
            occ.label?.trim() ||
            task?.title ||
            railRev?.name ||
            '',
          ...(sessionId && { sessionId }),
          action: 'done',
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
        ...(sessionId && { sessionId }),
        action: 'done',
      });
    },
    [
      tasks,
      taskOccurrencesMap,
      railRevisions,
      railTombstones,
      fire,
      sessionId,
    ],
  );

  const handleSetTaskPriority = useCallback(
    (taskId: string, priority: import('@dayrail/core').TaskPriority | null) => {
      // `priority: undefined` in a Partial<Task> patch means "clear it".
      // Upstream reducer spreads the patch into the task verbatim.
      void updateTask(
        taskId,
        { priority: priority ?? undefined },
        sessionId ?? undefined,
      );
    },
    [updateTask, sessionId],
  );

  const handleUndoTaskDone = useCallback(
    (rowId: string) => {
      const occ = taskOccurrencesMap[rowId];
      if (occ) {
        void reopenTaskOccurrence(occ.id, sessionId ?? undefined);
        return;
      }
      void updateTask(
        rowId,
        { status: 'pending', doneAt: undefined },
        sessionId ?? undefined,
      );
    },
    [taskOccurrencesMap, reopenTaskOccurrence, updateTask, sessionId],
  );

  const handleArchiveTask = useCallback(
    (rowId: string) => {
      const occ = taskOccurrencesMap[rowId];
      if (occ) {
        void archiveTaskOccurrence(occ.id, sessionId ?? undefined);
        return;
      }
      // Whole-task archive goes through store.archiveTask so the §10.6
      // D7 cascade archives any pending occurrences with it (the plain
      // updateTask status-flip skipped the cascade and left pending
      // splits surfacing everywhere).
      void archiveTask(rowId, sessionId ?? undefined);
    },
    [taskOccurrencesMap, archiveTaskOccurrence, archiveTask, sessionId],
  );

  const handleUnarchiveTask = useCallback(
    (rowId: string) => {
      const occ = taskOccurrencesMap[rowId];
      if (occ) {
        void reopenTaskOccurrence(occ.id, sessionId ?? undefined);
        return;
      }
      void updateTask(
        rowId,
        { status: 'pending', archivedAt: undefined },
        sessionId ?? undefined,
      );
    },
    [taskOccurrencesMap, reopenTaskOccurrence, updateTask, sessionId],
  );

  // Quick delete from the pill popover (the popover itself asks for a
  // second click). Like every other pill action it targets what the
  // pill shows: a split pill removes only that split — the parent task
  // and its other splits stay — while a plain task pill soft-deletes
  // the task to Trash. Both are session-tagged so ⤺ brings them back.
  const handleDeleteTask = useCallback(
    (rowId: string) => {
      const occ = taskOccurrencesMap[rowId];
      if (occ) {
        void removeTaskOccurrence(occ.id, sessionId ?? undefined);
        return;
      }
      void deleteTask(rowId, sessionId ?? undefined);
      setDetailTaskId((prev) => (prev === rowId ? null : prev));
    },
    [taskOccurrencesMap, removeTaskOccurrence, deleteTask, sessionId],
  );

  const handleToggleSubItem = useCallback(
    (taskId: string, subItemId: string) => {
      const task = tasks[taskId];
      const items = task?.subItems;
      if (!items || items.length === 0) return;
      const next = items.map((it) =>
        it.id === subItemId ? { ...it, done: !it.done } : it,
      );
      void updateTask(taskId, { subItems: next }, sessionId ?? undefined);
    },
    [tasks, updateTask, sessionId],
  );

  const handleOpenTaskProject = useCallback(
    (taskId: string) => {
      const task = tasks[taskId];
      if (!task) return;
      // Inbox is its own nav entry in the Tasks view, so route it
      // specifically; everything else goes to /tasks/line/:lineId.
      const target =
        task.lineId === INBOX_LINE_ID
          ? '/tasks/inbox'
          : `/tasks/line/${task.lineId}`;
      navigate(target);
    },
    [navigate, tasks],
  );

  const lineLookup = useCallback(
    (rowId: string) => {
      const occ = taskOccurrencesMap[rowId];
      const taskId = occ ? occ.taskId : rowId;
      const task = tasks[taskId];
      if (!task) return undefined;
      const line = lines[task.lineId];
      if (!line) return undefined;
      // Cycle pills surface Project context for ad-hoc tasks, but
      // Habit tasks usually repeat the Habit name as the task title,
      // so showing the owning line there just creates duplicate text.
      if (line.kind !== 'project') return undefined;
      return { name: lineDisplayName(line), color: line.color };
    },
    [tasks, taskOccurrencesMap, lines],
  );

  const handleQuickCreate = useCallback(
    (date: string, railId: string, title: string) => {
      // v0.4: `Rail.defaultLineId` removed. Quick-created tasks land
      // in Inbox; the user can re-home via the task detail drawer.
      void rails;
      const lineId = INBOX_LINE_ID;
      const maxOrder = Object.values(tasks)
        .filter((t) => t.lineId === lineId)
        .reduce((m, t) => Math.max(m, t.order), 0);
      void createTask(
        {
          id: `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
          lineId,
          title,
          order: maxOrder + 1,
          status: 'pending',
          slot: { cycleId: `cycle-${date}`, date, railId },
        },
        sessionId ?? undefined,
      );
    },
    [createTask, rails, tasks, sessionId],
  );

  const shiftWeek = useCallback((deltaDays: number) => {
    setAnchorDate((d) => {
      const next = new Date(d);
      next.setDate(next.getDate() + deltaDays);
      return next;
    });
  }, []);

  const handleUndoSession = useCallback(async () => {
    if (!sessionId) return;
    await undoEditSessionAction(sessionId);
    // `undoEditSession` closes the session inside the store. Open a
    // fresh one so any further edits this page-visit get grouped
    // together rather than leaking into "no session".
    const next = await openEditSession('cycle-planner');
    setSessionId(next.id);
  }, [sessionId, undoEditSessionAction, openEditSession]);

  return (
    <div className="flex min-h-screen w-full flex-col px-10 xl:px-14">
      <TopBar
          anchorDate={anchorDate}
          onPrev={() => shiftWeek(-7)}
          onNext={() => shiftWeek(7)}
          onToday={() => setAnchorDate(new Date())}
          onPickCycle={(monday) => setAnchorDate(monday)}
          changeCount={changeCount}
          onUndoSession={handleUndoSession}
          cycles={storedCycles}
          onUpsertCycle={async (startDate, label) => {
            await upsertCycle({ startDate, label });
          }}
          onRemoveCycle={async (id) => {
            await removeCycle(id);
          }}
        />

        <CycleSummaryStrip cycle={cycle} />

        {Object.keys(templates).length === 0 ? (
          <div className="pt-6 pb-16">
            <EmptyTemplatesHint />
          </div>
        ) : (
        <div className="flex flex-col gap-5 pt-6 pb-16">
          {groups.map(({ key, templateKey, days }) => {
            const tmpl = templateChoices.find((t) => t.key === templateKey);
            const sectionRails = railsByTemplate[templateKey] ?? [];
            return (
              <CycleSection
                key={key}
                templateKey={templateKey}
                templateLabel={tmpl?.label ?? templateKey}
                templateColor={tmpl?.color ?? 'slate'}
                rails={sectionRails}
                days={days}
                slotsByKey={slotMap}
                offRailByDate={offRailByDate}
                todayISO={todayISO}
                templateChoices={templateChoices}
                reflectedDates={reflectedDates}
                externalEventsByDate={externalEventsByDate}
                onOpenReflection={handleOpenReflection}
                onOverride={overrideDay}
                onClearOverride={clearOverride}
                onClearSlot={handleClearSlot}
                onMarkTaskDone={handleMarkTaskDone}
                onUndoTaskDone={handleUndoTaskDone}
                onArchiveTask={handleArchiveTask}
                onUnarchiveTask={handleUnarchiveTask}
                onDeleteTask={handleDeleteTask}
                onOpenTaskDetail={(rowId) => {
                  // Translate occurrence row → parent Task drawer.
                  const occ = taskOccurrencesMap[rowId];
                  setDetailTaskId(occ ? occ.taskId : rowId);
                }}
                onOpenTaskProject={(rowId) => {
                  const occ = taskOccurrencesMap[rowId];
                  handleOpenTaskProject(occ ? occ.taskId : rowId);
                }}
                onSetTaskPriority={handleSetTaskPriority}
                onToggleSubItem={handleToggleSubItem}
                onQuickCreate={handleQuickCreate}
                lineLookup={lineLookup}
              />
            );
          })}

        <CycleFooter cycle={cycle} groupCount={groups.length} />
      </div>
        )}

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

function TopBar({
  anchorDate,
  onPrev,
  onNext,
  onToday,
  onPickCycle,
  changeCount,
  onUndoSession,
  cycles,
  onUpsertCycle,
  onRemoveCycle,
}: {
  anchorDate: Date;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  onPickCycle: (monday: Date) => void;
  changeCount: number;
  onUndoSession: () => void;
  cycles: Record<string, import('@dayrail/core').Cycle>;
  onUpsertCycle: (startDate: string, label: string) => Promise<void>;
  onRemoveCycle: (id: string) => Promise<void>;
}) {
  const locale = useIntlLocale();
  const monday = startOfWeekMonday(anchorDate);
  const labelText = cycleLabel(monday, locale);
  const rangeText = cycleRangeLabel(monday, locale);
  const todayMondayIso = toIsoDate(startOfWeekMonday(new Date()));
  const isCurrentCycle = toIsoDate(monday) === todayMondayIso;
  const anchorIso = toIsoDate(monday);
  const storedForAnchor = cycles[`cycle-${anchorIso}`];
  return (
    <header className="sticky top-0 z-40 -mx-10 flex h-[52px] items-center justify-between gap-4 bg-surface-0 px-10 xl:-mx-14 xl:px-14">
      <div className="flex items-center gap-2">
        <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
          Cycle
        </span>
        <div className="inline-flex items-center gap-1 rounded-md bg-surface-1 px-2 py-1">
          <button
            type="button"
            onClick={onPrev}
            aria-label="Previous cycle"
            className="rounded-sm p-1 text-ink-tertiary transition hover:bg-surface-2 hover:text-ink-primary"
          >
            <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.8} />
          </button>
          <CyclePickerTrigger
            anchorDate={anchorDate}
            labelText={storedForAnchor?.label ?? labelText}
            rangeText={rangeText}
            isCurrentCycle={isCurrentCycle}
            storedLabel={storedForAnchor?.label}
            onPick={onPickCycle}
            onToday={onToday}
            onUpsertCycle={onUpsertCycle}
            onRemoveCycle={onRemoveCycle}
            storedCycleIdForAnchor={storedForAnchor?.id}
            cycles={cycles}
          />
          <button
            type="button"
            onClick={onNext}
            aria-label="Next cycle"
            className="rounded-sm p-1 text-ink-tertiary transition hover:bg-surface-2 hover:text-ink-primary"
          >
            <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.8} />
          </button>
        </div>
        <button
          type="button"
          onClick={onToday}
          className="rounded-sm px-2 py-1 font-mono text-2xs uppercase tracking-widest text-ink-tertiary transition hover:bg-surface-2 hover:text-ink-primary"
        >
          Today
        </button>
      </div>

      <div className="flex items-center gap-3">
        <EditSessionIndicator
          changeCount={changeCount}
          onUndo={onUndoSession}
        />
        <button
          type="button"
          aria-label="Cycle menu"
          className="rounded-sm p-1 text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary"
        >
          <MoreHorizontal className="h-4 w-4" strokeWidth={1.8} />
        </button>
      </div>
    </header>
  );
}

function CyclePickerTrigger({
  anchorDate,
  labelText,
  rangeText,
  isCurrentCycle,
  storedLabel,
  storedCycleIdForAnchor,
  cycles,
  onPick,
  onToday,
  onUpsertCycle,
  onRemoveCycle,
}: {
  anchorDate: Date;
  labelText: string;
  rangeText: string;
  isCurrentCycle: boolean;
  storedLabel?: string;
  storedCycleIdForAnchor?: string;
  cycles: Record<string, import('@dayrail/core').Cycle>;
  onPick: (monday: Date) => void;
  onToday: () => void;
  onUpsertCycle: (startDate: string, label: string) => Promise<void>;
  onRemoveCycle: (id: string) => Promise<void>;
}) {
  const { t } = useTranslation('cycle');
  const locale = useIntlLocale();
  const [open, setOpen] = useState(false);
  const [labelEditOpen, setLabelEditOpen] = useState(false);
  const [labelDraft, setLabelDraft] = useState('');
  const ime = useIme();
  const groups = useMemo(
    () => enumerateCycles(anchorDate, locale, { cycles }),
    [anchorDate, locale, cycles],
  );

  const anchorMondayIso = toIsoDate(startOfWeekMonday(anchorDate));

  const openLabelEdit = () => {
    setLabelDraft(storedLabel ?? '');
    setLabelEditOpen(true);
  };
  const submitLabel = async () => {
    const trimmed = labelDraft.trim();
    if (!trimmed) return;
    await onUpsertCycle(anchorMondayIso, trimmed);
    setLabelEditOpen(false);
  };
  const clearLabel = async () => {
    if (storedCycleIdForAnchor) {
      await onRemoveCycle(storedCycleIdForAnchor);
    }
    setLabelEditOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          // ERD §5.3 — fixed min-width so the prev / next chevrons +
          // the outer Today button stay put when the user clicks <
          // or > rapidly. The label text width varies by ~50px
          // (`6月` vs `Sep` vs `考研冲刺周`) and the "当前" badge
          // appears/disappears as the user navigates around today —
          // both shifts caused mis-clicks on Today previously.
          className="inline-flex min-w-[260px] items-center gap-1.5 rounded-sm px-1.5 py-0.5 text-left transition hover:bg-surface-2"
        >
          <Calendar
            className="h-3.5 w-3.5 shrink-0 text-ink-tertiary"
            strokeWidth={1.6}
          />
          <span className="truncate font-mono text-sm tabular-nums text-ink-primary">
            {labelText}
          </span>
          <span className="font-mono text-2xs tabular-nums text-ink-tertiary">
            · {rangeText}
          </span>
          {/* `当前` badge always reserves its slot: rendered visible
              when isCurrentCycle, and as an invisible placeholder of
              identical box otherwise. Without this the prev/next
              chevrons jump 30px every time you cross today. */}
          <span
            className={clsx(
              'shrink-0 rounded-sm px-1 font-mono text-[9px] uppercase tracking-widest',
              isCurrentCycle
                ? 'bg-ink-primary text-surface-0'
                : 'invisible',
            )}
          >
            {t('picker.current')}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        className="max-h-[460px] w-[300px] overflow-y-auto p-1"
      >
        <div className="flex items-center justify-between px-3 pb-1 pt-1.5">
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            Cycles
          </span>
          <button
            type="button"
            onClick={() => {
              onToday();
              setOpen(false);
            }}
            className="rounded-sm px-1.5 py-0.5 text-2xs text-ink-tertiary transition hover:bg-surface-2 hover:text-ink-primary"
          >
            {t('picker.backToCurrent')}
          </button>
        </div>

        {labelEditOpen ? (
          <div className="flex flex-col gap-1.5 px-3 py-2">
            <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
              {storedLabel ? t('picker.rename') : t('picker.labelCycle')} · {anchorMondayIso}
            </span>
            <input
              type="text"
              autoFocus
              value={labelDraft}
              onChange={(e) => setLabelDraft(e.target.value)}
              placeholder={t('picker.labelPlaceholder')}
              onCompositionStart={ime.onCompositionStart}
              onCompositionEnd={ime.onCompositionEnd}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !ime.isComposing(e)) {
                  e.preventDefault();
                  void submitLabel();
                } else if (e.key === 'Escape') {
                  setLabelEditOpen(false);
                }
              }}
              className="h-7 rounded-sm border border-hairline/60 bg-surface-0 px-2 text-xs text-ink-primary outline-none placeholder:text-ink-tertiary focus:border-ink-secondary"
            />
            <div className="flex items-center justify-end gap-1.5">
              {storedCycleIdForAnchor && (
                <button
                  type="button"
                  onClick={() => void clearLabel()}
                  className="mr-auto rounded-sm px-2 py-0.5 text-2xs text-ink-tertiary transition hover:bg-surface-2 hover:text-red-500"
                >
                  {t('picker.removeLabel')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setLabelEditOpen(false)}
                className="rounded-sm px-2 py-0.5 text-2xs text-ink-tertiary transition hover:bg-surface-2 hover:text-ink-primary"
              >
                {t('picker.cancel')}
              </button>
              <button
                type="button"
                onClick={() => void submitLabel()}
                className="rounded-sm bg-ink-primary px-2 py-0.5 text-2xs text-surface-0 transition hover:bg-ink-primary/90"
              >
                {t('picker.save')}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={openLabelEdit}
            className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-xs text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary"
          >
            {storedLabel
              ? t('picker.renameLabel', { label: storedLabel })
              : t('picker.addLabel')}
          </button>
        )}

        <div className="mx-3 my-1 h-px bg-surface-3" />

        {groups.map((g) => (
          <div key={`${g.year}-${g.month}`} className="flex flex-col">
            <span className="px-3 pb-0.5 pt-2 font-mono text-2xs uppercase tracking-widest text-ink-tertiary/80">
              {g.label}
            </span>
            {g.entries.map((entry) => {
              const active = toIsoDate(entry.monday) === anchorMondayIso;
              return (
                <button
                  key={entry.startIso}
                  type="button"
                  onClick={() => {
                    onPick(entry.monday);
                    setOpen(false);
                  }}
                  className={clsx(
                    'flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm transition',
                    active ? 'bg-surface-2' : 'hover:bg-surface-2',
                  )}
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-2">
                      {entry.customLabel ? (
                        <>
                          <span className="truncate text-xs text-ink-primary">
                            {entry.customLabel}
                          </span>
                          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary/80">
                            {entry.cycleLabel}
                          </span>
                        </>
                      ) : (
                        <span className="font-mono text-xs text-ink-primary">
                          {entry.cycleLabel}
                        </span>
                      )}
                    </span>
                    <span className="font-mono text-2xs tabular-nums text-ink-tertiary">
                      {entry.rangeLabel}
                    </span>
                  </span>
                  {entry.isCurrent && (
                    <span className="ml-auto rounded-sm bg-ink-primary px-1 font-mono text-[9px] uppercase tracking-widest text-surface-0">
                      {t('picker.current')}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}

function CycleFooter({
  cycle,
  groupCount,
}: {
  cycle: { days: CycleDay[]; slots: CycleSlot[] };
  groupCount: number;
}) {
  return (
    <footer className="flex items-center justify-between pt-3 font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
      <span>
        {cycle.days.length} days · {groupCount} sections · {cycle.slots.length} scheduled
      </span>
      <span>ERD §5.3 · live</span>
    </footer>
  );
}
