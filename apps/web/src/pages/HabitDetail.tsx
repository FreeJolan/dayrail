import { useHolidayDataset } from '@/lib/holidayUpdates';
import { useScheduleTasks } from '@/lib/useScheduleTasks';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { clsx } from 'clsx';
import { useNavigate } from 'react-router-dom';
import { Archive, ArrowUpRight, Check, Clock, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  findAffectedFutureAutoTasks,
  materializeAutoTasks,
  mondayOf,
  purgeFutureAutoTasks,
  selectHabitPhasesByLine,
  useStore,
  type HabitBinding,
  type Line,
  type Rail,
  type Task,
  type Template,
} from '@dayrail/core';
import { buildPhaseBands, type PhaseBand } from './reviewFromStore';
import { MarkdownField } from '@/components/MarkdownField';
import { RAIL_COLOR_HEX, RAIL_COLOR_STEP_4, RAIL_COLOR_STEP_6, RAIL_COLOR_STEP_7 } from '@/components/railColors';
import { RailPicker } from '@/components/RailPicker';
import {
  EffectiveFromPicker,
  resolveEffectiveFromValue,
  type EffectiveFromValue,
} from '@/components/EffectiveFromPicker';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/primitives/Popover';
import type { RailColor } from '@/data/sample';
import { useTranslation } from 'react-i18next';
import { useIntlLocale } from '@/i18n';
import { formatDate, formatIsoDate } from '@/i18n/format';
import { lineDisplayName } from '@/i18n/lineName';

// ERD §5.5.0 v0.4 habit detail page.
//
// Layout:
//   ● <habit name>                     (header — outside this file)
//   ──────────────────────────────────
//   Rhythm (14-day mini heatmap)
//   Schedule (bound Rails list)
//   Phases (handled by the existing HabitPhasePanel, above the fold)
//   Notes (long-form text)
//   Danger zone
//
// A: read-only rhythm strip. Click-to-backfill (B) is a follow-up
// commit — this file keeps strip cells static for now.

const WINDOW_DAYS = 14;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

interface Props {
  habit: Line;
}

export function HabitDetail({ habit }: Props) {
  const rails = useStore((s) => s.rails);
  const templates = useStore((s) => s.templates);
  const tasks = useScheduleTasks();
  const habitBindings = useStore((s) => s.habitBindings);
  const habitPhases = useStore((s) => s.habitPhases);
  const updateLine = useStore((s) => s.updateLine);
  const navigate = useNavigate();

  // Materialise auto-tasks for the strip window on open — §10.2
  // trigger point "Habit 详情页节奏带打开". Materializer is idempotent
  // so re-running on every navigation is fine.
  const holidays = useHolidayDataset();
  const windowEnd = useMemo(() => todayIso(), []);
  const windowStart = useMemo(
    () => isoDatePlus(windowEnd, -(WINDOW_DAYS - 1)),
    [windowEnd],
  );
  useEffect(() => {
    void materializeAutoTasks({ startDate: windowStart, endDate: windowEnd });
    // Cycle View materialiser closes the Monday-anchored cycle when
    // the window fully covers it — here we also fire the adjacent
    // cycle so the current week / previous week both get marked.
    const monday = mondayOf(windowStart);
    const prevMonday = isoDatePlus(monday, -7);
    void materializeAutoTasks({
      startDate: prevMonday,
      endDate: isoDatePlus(prevMonday, 6),
    });
    void materializeAutoTasks({
      startDate: monday,
      endDate: isoDatePlus(monday, 6),
    });
  }, [windowStart, windowEnd, holidays]);

  const bindings = useMemo<HabitBinding[]>(
    () =>
      Object.values(habitBindings)
        .filter((b) => b.habitId === habit.id)
        .sort((a, b) => a.createdAt - b.createdAt),
    [habitBindings, habit.id],
  );

  const updateTask = useStore((s) => s.updateTask);

  // ERD §5.5.0 B rhythm-strip click-to-backfill: one click retroactively
  // writes a terminal status to every auto-task on that date for this
  // habit. "clear" reverts to pending + wipes stamp fields. Multi-rail
  // habits: the action applies to all (rhythm cells reduce per-day to
  // one summary already, so a single interaction maps to "fix this
  // day").
  const handleRhythmBackfill = useCallback(
    (date: string, action: BackfillAction) => {
      const affected = Object.values(tasks).filter(
        (t) =>
          t.lineId === habit.id &&
          t.source === 'auto-habit' &&
          t.slot?.date === date &&
          t.status !== 'deleted',
      );
      if (affected.length === 0) return;
      const nowIso = new Date().toISOString();
      for (const t of affected) {
        if (action === 'clear') {
          void updateTask(t.id, {
            status: 'pending',
            doneAt: undefined,
            deferredAt: undefined,
            archivedAt: undefined,
          });
        } else if (action === 'done') {
          void updateTask(t.id, {
            status: 'done',
            doneAt: nowIso,
            deferredAt: undefined,
            archivedAt: undefined,
          });
        } else if (action === 'deferred') {
          void updateTask(t.id, {
            status: 'deferred',
            deferredAt: nowIso,
            doneAt: undefined,
            archivedAt: undefined,
          });
        } else {
          void updateTask(t.id, {
            status: 'archived',
            archivedAt: nowIso,
            doneAt: undefined,
            deferredAt: undefined,
          });
        }
      }
    },
    [tasks, habit.id, updateTask],
  );

  // Phase-band overlay on the rhythm strip — shared helper lifted from
  // reviewFromStore so Review + HabitDetail render bands the same way.
  const phaseBands = useMemo<PhaseBand[]>(() => {
    const phases = selectHabitPhasesByLine({ habitPhases }, habit.id);
    if (phases.length === 0) return [];
    const dates: string[] = [];
    for (let t = 0; t < WINDOW_DAYS; t++) {
      dates.push(isoDatePlus(windowStart, t));
    }
    return buildPhaseBands(phases, dates);
  }, [habitPhases, habit.id, windowStart]);

  return (
    <div className="flex flex-col gap-8">
      <RhythmStrip
        habitId={habit.id}
        windowStart={windowStart}
        windowEnd={windowEnd}
        tasks={tasks}
        color={habit.color}
        phaseBands={phaseBands}
        onBackfill={handleRhythmBackfill}
      />

      <ScheduleList
        habit={habit}
        bindings={bindings}
        rails={rails}
        templates={templates}
        onGoToTemplate={(templateKey) => navigate(`/templates/${templateKey}`)}
      />

      <NotesSection
        line={habit}
        onCommit={(note) => updateLine(habit.id, { note })}
      />

      <DangerSection line={habit} onArchive={() => navigate('/tasks/inbox')} />
    </div>
  );
}

// ------------------------------------------------------------------
// Rhythm strip (14-day).
// ------------------------------------------------------------------

type CellState = 'done' | 'deferred' | 'archived' | 'pending' | 'empty';

type BackfillAction = 'done' | 'deferred' | 'archived' | 'clear';

function RhythmStrip({
  habitId,
  windowStart,
  windowEnd,
  tasks,
  color,
  phaseBands,
  onBackfill,
}: {
  habitId: string;
  windowStart: string;
  windowEnd: string;
  tasks: Record<string, Task>;
  color?: RailColor;
  /** HabitPhase bands for the 14-day window. Each band annotates the
   *  columns where one phase was active. */
  phaseBands?: PhaseBand[];
  /** Retroactively write a status to every auto-task on `date` for
   *  this habit. Disabled / omitted → cells stay read-only. */
  onBackfill?: (date: string, action: BackfillAction) => void;
}) {
  const dates = useMemo(() => {
    const out: string[] = [];
    for (let t = 0; t < WINDOW_DAYS; t++) {
      out.push(isoDatePlus(windowStart, t));
    }
    return out;
  }, [windowStart]);

  // Index auto-tasks by date. Habit has 1+ bound rails, so a single
  // date may have 1+ occurrences. We reduce to one cell per date:
  // worst-status wins (deferred > archived > pending > done > empty).
  const cellByDate = useMemo<Record<string, CellState>>(() => {
    const byDate: Record<string, CellState> = {};
    for (const d of dates) byDate[d] = 'empty';
    for (const t of Object.values(tasks)) {
      if (!t.slot) continue;
      if (t.lineId !== habitId) continue;
      const d = t.slot.date;
      if (d < windowStart || d > windowEnd) continue;
      byDate[d] = reduceCell(byDate[d]!, t.status);
    }
    return byDate;
  }, [dates, tasks, habitId, windowStart, windowEnd]);

  const accent: RailColor = (color ?? 'slate') as RailColor;
  const { t } = useTranslation('habits');

  return (
    <section aria-label="Habit rhythm" className="flex flex-col gap-3">
      <header className="flex items-baseline justify-between">
        <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
          Rhythm
        </span>
        <span className="font-mono text-2xs tabular-nums text-ink-tertiary">
          {t('rhythm.window', { count: WINDOW_DAYS })}
        </span>
      </header>
      {phaseBands && phaseBands.length > 0 && (
        <RhythmPhaseBandRow
          bands={phaseBands}
          totalCols={WINDOW_DAYS}
          dates={dates}
          cellByDate={cellByDate}
        />
      )}
      <div className="flex items-end gap-1">
        {dates.map((d) => (
          <RhythmCell
            key={d}
            date={d}
            state={cellByDate[d]!}
            accent={accent}
            isLast={d === windowEnd}
            {...(onBackfill && { onBackfill })}
          />
        ))}
      </div>
      <Legend />
    </section>
  );
}

function RhythmPhaseBandRow({
  bands,
  totalCols,
  dates,
  cellByDate,
}: {
  bands: PhaseBand[];
  totalCols: number;
  dates: string[];
  cellByDate: Record<string, CellState>;
}) {
  // Mirrors Review's PhaseBandRow but flex-based to line up with the
  // cell row (which is also flex, not a table). Each band occupies
  // columns [startCol, endCol] inclusive; gaps between bands render
  // as empty flex filler so alignment stays exact. Per-band match%
  // is appended next to the label so the user can see training/taper
  // phase adherence at a glance without leaving the page.
  const sorted = [...bands].sort((a, b) => a.startCol - b.startCol);
  const segments: React.ReactNode[] = [];
  let cursor = 0;
  for (const band of sorted) {
    if (band.startCol > cursor) {
      segments.push(
        <div
          key={`gap-${cursor}`}
          className="shrink-0"
          style={{ flex: `${band.startCol - cursor} 1 0` }}
        />,
      );
    }
    const span = band.endCol - band.startCol + 1;
    const stats = bandStats(band, dates, cellByDate);
    segments.push(
      <div
        key={`band-${band.phaseId}`}
        title={
          stats.applied > 0
            ? `${band.label} · ${stats.done}/${stats.applied} · ${stats.matchPct}% match`
            : band.label
        }
        className="flex min-w-0 shrink-0 items-center justify-between gap-1.5 rounded-sm bg-surface-3 px-1.5 py-0.5 font-mono text-2xs uppercase tracking-widest text-ink-secondary"
        style={{ flex: `${span} 1 0` }}
      >
        <span className="min-w-0 truncate">{band.label}</span>
        {stats.applied > 0 && (
          <span className="shrink-0 tabular-nums text-ink-tertiary">
            {stats.matchPct}%
          </span>
        )}
      </div>,
    );
    cursor = band.endCol + 1;
  }
  if (cursor < totalCols) {
    segments.push(
      <div
        key={`gap-${cursor}-tail`}
        className="shrink-0"
        style={{ flex: `${totalCols - cursor} 1 0` }}
      />,
    );
  }
  return <div className="flex items-center gap-1">{segments}</div>;
}

/** done / applied counts for the dates spanned by a phase band. Empty
 *  cells (habit not scheduled that day) don't contribute to the
 *  denominator — same rule as the Review heatmap's per-row stats. */
function bandStats(
  band: PhaseBand,
  dates: string[],
  cellByDate: Record<string, CellState>,
): { done: number; applied: number; matchPct: number } {
  let done = 0;
  let applied = 0;
  for (let i = band.startCol; i <= band.endCol; i++) {
    const date = dates[i];
    if (!date) continue;
    const state = cellByDate[date];
    if (!state || state === 'empty') continue;
    applied++;
    if (state === 'done') done++;
  }
  return {
    done,
    applied,
    matchPct: applied === 0 ? 0 : Math.round((done / applied) * 100),
  };
}

function RhythmCell({
  date,
  state,
  accent,
  isLast,
  onBackfill,
}: {
  date: string;
  state: CellState;
  accent: RailColor;
  isLast: boolean;
  onBackfill?: (date: string, action: BackfillAction) => void;
}) {
  const { t } = useTranslation('habits');
  const locale = useIntlLocale();
  const [open, setOpen] = useState(false);
  const canBackfill = state !== 'empty' && !!onBackfill;
  const stateLabel = t(STATE_LABEL_KEY[state]);

  const swatch = (
    <span
      aria-hidden
      className={clsx(
        'h-8 w-full rounded-sm transition',
        state === 'empty' && 'bg-surface-2',
        canBackfill && 'hover:ring-1 hover:ring-ink-tertiary/30',
      )}
      style={styleFor(state, accent)}
    />
  );

  const label = (
    <span
      className={clsx(
        'font-mono text-2xs tabular-nums',
        isLast ? 'text-ink-primary' : 'text-ink-tertiary',
      )}
    >
      {formatIsoDate(date, { month: '2-digit', day: '2-digit' }, locale)}
    </span>
  );

  if (!canBackfill) {
    return (
      <div
        className="flex flex-1 flex-col items-center gap-1"
        title={t('rhythm.cellTitle', { date, state: stateLabel })}
      >
        {swatch}
        {label}
      </div>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex flex-1 flex-col items-center gap-1 rounded-sm text-left"
          title={t('rhythm.cellTitleBackfill', { date, state: stateLabel })}
          aria-label={t('rhythm.cellTitle', { date, state: stateLabel })}
        >
          {swatch}
          {label}
        </button>
      </PopoverTrigger>
      <PopoverContent align="center" sideOffset={6} className="w-[200px] p-1">
        <div className="flex flex-col gap-0.5 px-3 py-1.5">
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            Backfill · {date}
          </span>
          <span className="text-xs text-ink-tertiary">
            {t('rhythm.current', { state: stateLabel })}
          </span>
        </div>
        <ul className="flex flex-col">
          <BackfillOption
            current={state}
            target="done"
            label={t('backfill.done')}
            icon={Check}
            onSelect={() => {
              onBackfill(date, 'done');
              setOpen(false);
            }}
          />
          <BackfillOption
            current={state}
            target="deferred"
            label={t('backfill.deferred')}
            icon={Clock}
            onSelect={() => {
              onBackfill(date, 'deferred');
              setOpen(false);
            }}
          />
          <BackfillOption
            current={state}
            target="archived"
            label={t('backfill.archived')}
            icon={Archive}
            onSelect={() => {
              onBackfill(date, 'archived');
              setOpen(false);
            }}
          />
          <div className="mx-3 my-1 h-px bg-surface-3" />
          <BackfillOption
            current={state}
            target="pending"
            label={t('backfill.clear')}
            icon={X}
            onSelect={() => {
              onBackfill(date, 'clear');
              setOpen(false);
            }}
          />
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function BackfillOption({
  current,
  target,
  label,
  icon: Icon,
  onSelect,
}: {
  current: CellState;
  target: CellState;
  label: string;
  icon: typeof Check;
  onSelect: () => void;
}) {
  const active = current === target;
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        className={clsx(
          'flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm transition',
          active ? 'bg-surface-2 text-ink-primary' : 'text-ink-secondary hover:bg-surface-2 hover:text-ink-primary',
        )}
      >
        <Icon
          className="h-3.5 w-3.5 text-ink-tertiary"
          strokeWidth={1.8}
        />
        <span className="flex-1">{label}</span>
        {active && (
          <Check
            className="h-3.5 w-3.5 text-ink-tertiary"
            strokeWidth={2}
          />
        )}
      </button>
    </li>
  );
}

// Catalog keys, resolved with t() at render (the language can change
// at runtime).
const STATE_LABEL_KEY = {
  done: 'state.done',
  deferred: 'state.deferred',
  archived: 'state.archived',
  pending: 'state.pending',
  empty: 'state.empty',
} as const satisfies Record<CellState, string>;

function reduceCell(prev: CellState, status: Task['status']): CellState {
  // Rank: lower wins (deferred flags a day as "problem"; done is best).
  const rank: Record<CellState, number> = {
    deferred: 0,
    archived: 1,
    pending: 2,
    done: 3,
    empty: 4,
  };
  let next: CellState;
  if (status === 'done') next = 'done';
  else if (status === 'deferred') next = 'deferred';
  else if (status === 'archived') next = 'archived';
  else if (status === 'pending') next = 'pending';
  else return prev;
  return rank[next] < rank[prev] ? next : prev;
}

function styleFor(state: CellState, color: RailColor): React.CSSProperties | undefined {
  if (state === 'done') return { background: RAIL_COLOR_HEX[color] };
  if (state === 'archived')
    return {
      background: 'var(--surface-1, #F9F9F8)',
      backgroundImage: `repeating-linear-gradient(-45deg, ${RAIL_COLOR_STEP_6[color]} 0 1.5px, transparent 1.5px 6px)`,
    };
  if (state === 'deferred')
    return {
      background: 'var(--surface-1, #F9F9F8)',
      backgroundImage: `repeating-linear-gradient(-45deg, ${RAIL_COLOR_STEP_7[color]} 0 1.5px, transparent 1.5px 6px)`,
    };
  if (state === 'pending') return { background: RAIL_COLOR_STEP_4[color] };
  return undefined;
}

function Legend() {
  const { t } = useTranslation('habits');
  return (
    <div className="flex items-center gap-3 font-mono text-2xs text-ink-tertiary">
      <LegendSwatch label={t(STATE_LABEL_KEY.done)} className="bg-ink-primary/70" />
      <LegendSwatch label={t(STATE_LABEL_KEY.deferred)} hatched tone="warn" />
      <LegendSwatch label={t(STATE_LABEL_KEY.archived)} hatched tone="skip" />
      <LegendSwatch label={t(STATE_LABEL_KEY.pending)} className="bg-surface-3" />
      <LegendSwatch label={t(STATE_LABEL_KEY.empty)} className="bg-surface-2" />
    </div>
  );
}

function LegendSwatch({
  label,
  className,
  hatched,
  tone,
}: {
  label: string;
  className?: string;
  hatched?: boolean;
  tone?: 'warn' | 'skip';
}) {
  const hatchColor = tone === 'warn' ? '#d4a24c88' : '#9ca39c88';
  return (
    <span className="inline-flex items-center gap-1">
      <span
        aria-hidden
        className={clsx('block h-2.5 w-2.5 rounded-sm', className)}
        style={
          hatched
            ? {
                background: 'var(--surface-1, #F9F9F8)',
                backgroundImage: `repeating-linear-gradient(-45deg, ${hatchColor} 0 1.5px, transparent 1.5px 4px)`,
              }
            : undefined
        }
      />
      {label}
    </span>
  );
}

// ------------------------------------------------------------------
// Schedule list — bound Rails.
// ------------------------------------------------------------------

function ScheduleList({
  habit,
  bindings,
  rails,
  templates,
  onGoToTemplate,
}: {
  habit: Line;
  bindings: HabitBinding[];
  rails: Record<string, Rail>;
  templates: Record<string, Template>;
  onGoToTemplate: (templateKey: string) => void;
}) {
  const { t } = useTranslation('habits');
  const habitName = lineDisplayName(habit);
  const [formOpen, setFormOpen] = useState(false);
  // §10.5 Phase 4 · per-section "apply from" picker — affects every
  // binding upsert / removal triggered from this Schedule section.
  const [effectiveFromValue, setEffectiveFromValue] =
    useState<EffectiveFromValue>({ mode: 'today' });
  const effectiveFrom = useMemo(
    () => resolveEffectiveFromValue(effectiveFromValue),
    [effectiveFromValue],
  );
  const upsertHabitBinding = useStore((s) => s.upsertHabitBinding);
  const removeHabitBinding = useStore((s) => s.removeHabitBinding);
  const openEditSession = useStore((s) => s.openEditSession);
  const closeEditSession = useStore((s) => s.closeEditSession);
  const storeState = useStore.getState;

  const availableRails = useMemo(
    () =>
      Object.values(rails).sort((a, b) => {
        if (a.templateKey !== b.templateKey) {
          return a.templateKey.localeCompare(b.templateKey);
        }
        return a.startMinutes - b.startMinutes;
      }),
    [rails],
  );

  const handleAddBinding = useCallback(
    async (opts: { railId: string; weekdays?: number[] }) => {
      await upsertHabitBinding({
        habitId: habit.id,
        railId: opts.railId,
        ...(opts.weekdays && opts.weekdays.length > 0
          ? { weekdays: opts.weekdays }
          : {}),
        ...(effectiveFrom && { effectiveFrom }),
      });
      // Materialize immediately so the rhythm strip shows today's /
      // upcoming auto-tasks without requiring a page reload. The
      // useEffect-based materialization only fires on window change.
      await materializeAutoTasks({
        startDate: todayIso(),
        endDate: isoDatePlus(todayIso(), 27),
      });
      setFormOpen(false);
    },
    [upsertHabitBinding, habit.id, effectiveFrom],
  );

  // ERD §10.3 — config-change purge. A habit schedule edit can
  // invalidate future pending auto-tasks. We (1) count how many would
  // be affected, (2) confirm with the user, (3) open an Edit Session
  // so save + purge + re-materialize are one undoable batch.
  const handleUpdateWeekdays = useCallback(
    async (bindingId: string, weekdays: number[] | undefined) => {
      const existing = bindings.find((b) => b.id === bindingId);
      if (!existing) return;
      const sameWeekdays = weekdaysEqual(existing.weekdays, weekdays);
      if (sameWeekdays) return; // no-op — skip confirm and purge

      const affected = findAffectedFutureAutoTasks(storeState(), {
        habitId: existing.habitId,
        railId: existing.railId,
      });

      if (affected.length > 0) {
        const ok = window.confirm(
          t('schedule.updateConfirm', {
            habit: habitName,
            rail: rails[existing.railId]?.name ?? existing.railId,
            count: affected.length,
          }),
        );
        if (!ok) return;
      }

      const session = await openEditSession('habit-binding-edit');
      try {
        await upsertHabitBinding({
          id: bindingId,
          habitId: existing.habitId,
          railId: existing.railId,
          ...(weekdays && weekdays.length > 0 ? { weekdays } : {}),
          ...(effectiveFrom && { effectiveFrom }),
        }, session.id);
        await purgeFutureAutoTasks(
          { habitId: existing.habitId, railId: existing.railId },
          session.id,
        );
        // Re-materialize the local rhythm-strip window so the change
        // is visible immediately.
        await materializeAutoTasks({
          startDate: todayIso(),
          endDate: isoDatePlus(todayIso(), 27),
        });
      } finally {
        await closeEditSession(session.id);
      }
    },
    [
      bindings,
      habitName,
      t,
      rails,
      storeState,
      upsertHabitBinding,
      openEditSession,
      closeEditSession,
      effectiveFrom,
    ],
  );

  const handleRemoveBinding = useCallback(
    async (bindingId: string) => {
      const binding = bindings.find((b) => b.id === bindingId);
      if (!binding) return;
      const rail = rails[binding.railId];
      const affected = findAffectedFutureAutoTasks(storeState(), {
        habitId: binding.habitId,
        railId: binding.railId,
      });
      const railName = rail?.name ?? binding.railId;
      const msg =
        affected.length > 0
          ? t('schedule.removeConfirm', {
              habit: habitName,
              rail: railName,
              count: affected.length,
            })
          : t('schedule.removeConfirmNone', { habit: habitName, rail: railName });
      if (!window.confirm(msg)) return;

      const session = await openEditSession('habit-binding-remove');
      try {
        await removeHabitBinding(bindingId, session.id, effectiveFrom);
        await purgeFutureAutoTasks(
          { habitId: binding.habitId, railId: binding.railId },
          session.id,
        );
      } finally {
        await closeEditSession(session.id);
      }
    },
    [
      bindings,
      rails,
      habitName,
      t,
      storeState,
      removeHabitBinding,
      openEditSession,
      closeEditSession,
      effectiveFrom,
    ],
  );

  return (
    <section aria-label="Habit schedule" className="flex flex-col gap-2">
      <header className="flex items-baseline justify-between gap-3">
        <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
          Schedule
        </span>
        <div className="flex items-center gap-3">
          <EffectiveFromPicker
            value={effectiveFromValue}
            onChange={setEffectiveFromValue}
          />
          <span className="font-mono text-2xs tabular-nums text-ink-tertiary">
            {t('schedule.count', { count: bindings.length })}
          </span>
        </div>
      </header>
      {bindings.length === 0 && !formOpen && (
        <p className="rounded-md bg-surface-1 px-3 py-2.5 text-xs text-ink-tertiary">
          {t('schedule.empty')}
        </p>
      )}
      {bindings.length > 0 && (
        <ul className="flex flex-col gap-1">
          {bindings.map((binding) => {
            const rail = rails[binding.railId];
            if (!rail) return null;
            return (
              <ScheduleRow
                key={binding.id}
                binding={binding}
                rail={rail}
                templateName={templates[rail.templateKey]?.name ?? rail.templateKey}
                onGoToTemplate={() => onGoToTemplate(rail.templateKey)}
                onUpdateWeekdays={(weekdays) =>
                  void handleUpdateWeekdays(binding.id, weekdays)
                }
                onRemove={() => void handleRemoveBinding(binding.id)}
              />
            );
          })}
        </ul>
      )}
      {formOpen ? (
        <NewBindingForm
          rails={availableRails}
          templates={templates}
          onSubmit={(opts) => void handleAddBinding(opts)}
          onCancel={() => setFormOpen(false)}
        />
      ) : (
        <button
          type="button"
          onClick={() => setFormOpen(true)}
          disabled={availableRails.length === 0}
          className={clsx(
            'inline-flex items-center gap-1.5 self-start rounded-md border border-dashed px-3 py-1.5 text-xs transition',
            availableRails.length === 0
              ? 'cursor-not-allowed border-ink-tertiary/30 text-ink-tertiary/60'
              : 'border-ink-tertiary/50 text-ink-secondary hover:border-ink-secondary hover:text-ink-primary',
          )}
          title={
            availableRails.length === 0
              ? t('schedule.noRailsHint')
              : undefined
          }
        >
          <Plus className="h-3 w-3" strokeWidth={1.8} />
          {t('schedule.new')}
        </button>
      )}
    </section>
  );
}

function ScheduleRow({
  binding,
  rail,
  templateName,
  onGoToTemplate,
  onUpdateWeekdays,
  onRemove,
}: {
  binding: HabitBinding;
  rail: Rail;
  templateName: string;
  onGoToTemplate: () => void;
  onUpdateWeekdays: (weekdays: number[] | undefined) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation('habits');
  const locale = useIntlLocale();
  const start = formatMinutes(rail.startMinutes);
  const end = formatMinutes(rail.startMinutes + rail.durationMinutes);
  const [editingWeekdays, setEditingWeekdays] = useState(false);
  const calendarRules = useStore((s) => s.calendarRules);
  // Weekdays the rail's template is actually active on — derived from
  // the template's weekday-kind CalendarRule. Other rule kinds (single
  // date / cycle / date-range) are time-specific and not summarised
  // as a weekday set; fall back to "all seven" when no weekday rule
  // exists, which is the permissive choice.
  const templateActiveDays = useMemo(() => {
    const rule = calendarRules[`cr-weekday-${rail.templateKey}`];
    if (!rule || rule.kind !== 'weekday') return new Set([0, 1, 2, 3, 4, 5, 6]);
    const raw = (rule.value as { weekdays?: number[] }).weekdays;
    if (!raw || raw.length === 0) return new Set([0, 1, 2, 3, 4, 5, 6]);
    return new Set(raw);
  }, [calendarRules, rail.templateKey]);
  // binding.weekdays ∩ template-active-days. Empty = the binding
  // filters out every day the template fires on — no task ever
  // materializes. Classic pitfall: user picks weekdays=[Mon] for a
  // habit bound to a Restday rail.
  const uncoveredWeekdays = useMemo(() => {
    if (!binding.weekdays) return [];
    return binding.weekdays.filter((d) => !templateActiveDays.has(d));
  }, [binding.weekdays, templateActiveDays]);
  const bindingWouldFire = !binding.weekdays || uncoveredWeekdays.length < binding.weekdays.length;
  return (
    <li className="group flex items-start gap-3 rounded-md bg-surface-1 px-3 py-2.5 transition hover:bg-surface-2">
      <span
        aria-hidden
        className="mt-1 h-5 w-[3px] shrink-0 rounded-sm"
        style={{ background: RAIL_COLOR_HEX[rail.color as RailColor] }}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-baseline gap-2">
          <span className="text-sm text-ink-primary">{rail.name}</span>
          <span className="font-mono text-2xs tabular-nums text-ink-tertiary">
            {start}–{end} · {templateName}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            {t('schedule.weekdays')}
          </span>
          {editingWeekdays ? (
            <WeekdayPicker
              value={binding.weekdays}
              onCommit={(next) => {
                onUpdateWeekdays(next);
                setEditingWeekdays(false);
              }}
              onCancel={() => setEditingWeekdays(false)}
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditingWeekdays(true)}
              className="inline-flex items-center gap-1 rounded-sm border border-dashed border-hairline/50 px-1.5 py-0.5 text-xs text-ink-secondary transition hover:border-ink-secondary hover:bg-surface-3 hover:text-ink-primary"
              title={t('schedule.editWeekdaysHint')}
            >
              {binding.weekdays && binding.weekdays.length > 0
                ? weekdaysLabel(binding.weekdays, locale)
                : t('schedule.everyDay')}
              <Pencil className="h-3 w-3 text-ink-tertiary" strokeWidth={1.8} />
            </button>
          )}
        </div>
        {!bindingWouldFire && (
          <p className="rounded-sm bg-warn/20 px-1.5 py-0.5 text-2xs text-warn">
            ⚠ {t('schedule.noOverlap', { template: templateName })}
          </p>
        )}
        {bindingWouldFire && uncoveredWeekdays.length > 0 && (
          <p className="rounded-sm bg-warn/10 px-1.5 py-0.5 text-2xs text-warn">
            ⚠{' '}
            {t('schedule.partialOverlap', {
              template: templateName,
              days: weekdaysLabel(uncoveredWeekdays, locale),
            })}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={onGoToTemplate}
        className="mt-0.5 flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-tertiary transition hover:bg-surface-3 hover:text-ink-primary"
        title={t('schedule.editRailHint')}
      >
        Rail
        <ArrowUpRight className="h-3 w-3" strokeWidth={1.8} />
      </button>
      <button
        type="button"
        onClick={onRemove}
        className="mt-0.5 flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-tertiary transition hover:bg-surface-3 hover:text-warn"
        title={t('schedule.unbind')}
      >
        <X className="h-3 w-3" strokeWidth={1.8} />
      </button>
    </li>
  );
}

function weekdaysEqual(a?: number[], b?: number[]): boolean {
  const normA = a && a.length > 0 ? [...a].sort((x, y) => x - y) : [];
  const normB = b && b.length > 0 ? [...b].sort((x, y) => x - y) : [];
  if (normA.length !== normB.length) return false;
  return normA.every((v, i) => v === normB[i]);
}

// ERD §9.7 — weekday names come from Intl, never a hand-written table.
// Weekday indices follow Date#getDay (0 = Sunday).
const WEEKDAY_INDICES = [0, 1, 2, 3, 4, 5, 6];

function weekdayName(
  idx: number,
  width: 'narrow' | 'short',
  locale: string,
): string {
  // 2024-01-07 was a Sunday, so +idx lands on weekday `idx`.
  return formatDate(new Date(2024, 0, 7 + idx), { weekday: width }, locale);
}

/** Labels for the seven weekday toggles (Sunday first): narrow names
 *  when the locale keeps them distinct (zh: 日 一 二 …), short names
 *  otherwise (en narrow is the ambiguous S M T W T F S). */
function weekdayButtonLabels(locale: string): string[] {
  const narrow = WEEKDAY_INDICES.map((i) => weekdayName(i, 'narrow', locale));
  if (new Set(narrow).size === narrow.length) return narrow;
  return WEEKDAY_INDICES.map((i) => weekdayName(i, 'short', locale));
}

/** "周一 / 周三" · "Mon / Wed". */
function weekdaysLabel(weekdays: number[], locale: string): string {
  return weekdays
    .slice()
    .sort((a, b) => a - b)
    .map((w) => weekdayName(w, 'short', locale))
    .join(' / ');
}

function WeekdayPicker({
  value,
  onCommit,
  onCancel,
}: {
  value?: number[];
  onCommit: (weekdays: number[] | undefined) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation('habits');
  const locale = useIntlLocale();
  const [draft, setDraft] = useState<number[]>(value ?? []);
  return (
    <div className="flex items-center gap-1">
      {weekdayButtonLabels(locale).map((name, idx) => {
        const active = draft.includes(idx);
        return (
          <button
            key={idx}
            type="button"
            onClick={() =>
              setDraft((prev) =>
                prev.includes(idx)
                  ? prev.filter((x) => x !== idx)
                  : [...prev, idx].sort(),
              )
            }
            className={clsx(
              'h-6 min-w-6 rounded-sm px-1 text-2xs transition',
              active
                ? 'bg-ink-primary text-surface-0'
                : 'bg-surface-2 text-ink-tertiary hover:bg-surface-3',
            )}
          >
            {name}
          </button>
        );
      })}
      <button
        type="button"
        onClick={() => onCommit(draft.length === 0 ? undefined : draft)}
        className="ml-1 rounded-sm bg-ink-primary px-2 py-0.5 text-2xs text-surface-0 transition hover:bg-ink-primary/90"
      >
        {t('schedule.save')}
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="rounded-sm px-1.5 py-0.5 text-2xs text-ink-tertiary transition hover:bg-surface-3"
      >
        {t('schedule.cancel')}
      </button>
    </div>
  );
}

// Inline "create a new HabitBinding" form. Lets the user pick an
// existing rail + weekday filter; does NOT create new rails (for that
// they go to Template Editor).
function NewBindingForm({
  rails,
  templates,
  onSubmit,
  onCancel,
}: {
  rails: Rail[];
  templates: Record<string, Template>;
  onSubmit: (opts: { railId: string; weekdays?: number[] }) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation('habits');
  const locale = useIntlLocale();
  // ERD §6.7.9 — explicit two-step: pick a template, then a rail within
  // it. Template options are the distinct templates that actually have
  // rails, so every option yields a non-empty rail list.
  const templateOptions = useMemo(() => {
    const keys = Array.from(new Set(rails.map((r) => r.templateKey)));
    return keys
      .map((k) => ({ key: k, name: templates[k]?.name ?? k }))
      .sort((a, b) => a.key.localeCompare(b.key));
  }, [rails, templates]);
  const [railId, setRailId] = useState(rails[0]?.id ?? '');
  const [tplKey, setTplKey] = useState<string>(
    () =>
      rails.find((r) => r.id === railId)?.templateKey ??
      templateOptions[0]?.key ??
      '',
  );
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const railsInTpl = useMemo(
    () => rails.filter((r) => r.templateKey === tplKey),
    [rails, tplKey],
  );

  const submit = useCallback(() => {
    if (!railId) return;
    onSubmit({
      railId,
      ...(weekdays.length > 0 ? { weekdays } : {}),
    });
  }, [railId, weekdays, onSubmit]);

  return (
    <div className="flex flex-col gap-3 rounded-md bg-surface-1 px-3 py-3">
      <div className="flex items-center gap-2 text-xs text-ink-secondary">
        <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
          {t('form.template')}
        </span>
        <select
          value={tplKey}
          onChange={(e) => {
            const next = e.target.value;
            setTplKey(next);
            // Re-seed the rail to the first one in the chosen template.
            setRailId(rails.find((r) => r.templateKey === next)?.id ?? '');
          }}
          className="rounded-md border border-hairline/60 bg-surface-0 px-2 py-1 text-sm text-ink-primary outline-none transition focus:border-hairline"
          aria-label={t('form.template')}
        >
          {templateOptions.map((tpl) => (
            <option key={tpl.key} value={tpl.key}>
              {tpl.name}
            </option>
          ))}
        </select>
      </div>
      <div className="flex items-center gap-2 text-xs text-ink-secondary">
        <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
          {t('form.rail')}
        </span>
        <RailPicker
          rails={railsInTpl}
          templates={templates}
          value={railId}
          onChange={setRailId}
          flat
          className="flex-1"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
          {t('form.weekdays')}
        </span>
        <span className="text-2xs text-ink-tertiary">
          {t('form.weekdaysHint')}
        </span>
        {weekdayButtonLabels(locale).map((name, idx) => {
          const active = weekdays.includes(idx);
          return (
            <button
              key={idx}
              type="button"
              onClick={() =>
                setWeekdays((prev) =>
                  prev.includes(idx)
                    ? prev.filter((x) => x !== idx)
                    : [...prev, idx].sort(),
                )
              }
              className={clsx(
                'h-6 min-w-6 rounded-sm px-1 text-2xs transition',
                active
                  ? 'bg-ink-primary text-surface-0'
                  : 'bg-surface-2 text-ink-tertiary hover:bg-surface-3',
              )}
            >
              {name}
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md px-3 py-1 text-xs text-ink-tertiary transition hover:bg-surface-2 hover:text-ink-primary"
        >
          {t('form.cancel')}
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={!railId}
          className="rounded-md bg-ink-primary px-3 py-1 text-xs text-surface-0 transition hover:bg-ink-primary/90 disabled:opacity-50"
        >
          {t('form.bind')}
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------
// Notes.
// ------------------------------------------------------------------

function NotesSection({
  line,
  onCommit,
}: {
  line: Line;
  onCommit: (note: string | undefined) => void;
}) {
  const { t } = useTranslation('habits');
  return (
    <section aria-label="Habit notes" className="flex flex-col gap-2">
      <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
        Notes
      </span>
      <MarkdownField
        value={line.note}
        onCommit={onCommit}
        placeholder={t('notes.placeholder')}
        dialogTitle={t('notes.dialogTitle', { name: lineDisplayName(line) })}
        ariaLabel={t('notes.aria')}
      />
    </section>
  );
}

// ------------------------------------------------------------------
// Danger zone.
// ------------------------------------------------------------------

function DangerSection({
  line,
  onArchive,
}: {
  line: Line;
  onArchive: () => void;
}) {
  const { t } = useTranslation('habits');
  const updateLine = useStore((s) => s.updateLine);
  const deleteLine = useStore((s) => s.deleteLine);
  const handleArchive = useCallback(() => {
    const msg = t('danger.archiveConfirm', { name: lineDisplayName(line) });
    if (!window.confirm(msg)) return;
    void updateLine(line.id, {
      status: 'archived',
      archivedAt: Date.now(),
    });
    onArchive();
  }, [line, t, updateLine, onArchive]);
  const handleDelete = useCallback(() => {
    const msg = t('danger.deleteConfirm', { name: lineDisplayName(line) });
    if (!window.confirm(msg)) return;
    void deleteLine(line.id);
    onArchive();
  }, [line, t, deleteLine, onArchive]);
  return (
    <section
      aria-label="Habit danger zone"
      className="flex flex-col gap-2 pt-2"
    >
      <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
        Danger
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={handleArchive}
          className="inline-flex items-center gap-1.5 rounded-md bg-surface-1 px-3 py-1.5 text-xs text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary"
        >
          <Archive className="h-3.5 w-3.5" strokeWidth={1.8} />
          {t('danger.archive')}
        </button>
        <button
          type="button"
          onClick={handleDelete}
          className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs text-ink-tertiary transition hover:bg-surface-2 hover:text-warn"
        >
          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
          {t('danger.delete')}
        </button>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------
// Helpers.
// ------------------------------------------------------------------

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isoDatePlus(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatMinutes(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

