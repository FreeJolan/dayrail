import { Archive, ArrowUpRight, Check, Clock } from 'lucide-react';
import { formatNumber } from '@/i18n/format';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import type { RailColor } from '@/data/sample';
import {
  CTA_HEX,
  RAIL_COLOR_HEX,
  RAIL_COLOR_STEP_4,
  RAIL_COLOR_STEP_6,
} from './railColors';
import { NoteHoverPopover } from './NoteHoverPopover';

export type TimelineTaskState =
  | 'pending'
  | 'unmarked' // pending but the rail window has ended
  | 'done'
  | 'deferred'
  | 'archived';

export interface TimelineTask {
  id: string;
  title: string;
  /** ERD §10.6 v0.11 — set on occurrence rows whose label differs from
   *  the parent Task title; rendered as a small subtitle so the user
   *  knows which Task the occurrence belongs to. */
  parentTitle?: string;
  state: TimelineTaskState;
  hasNote: boolean;
  /** Full Markdown source — used by the `· 备注` badge's hover popover
   *  to render the note with structure instead of a plain-text blurb.
   *  Only populated when `hasNote` is true. */
  note?: string;
  subItemsDone: number;
  subItemsTotal: number;
  milestonePercent?: number;
  isAutoTask: boolean;
  /** ERD §10.6 v0.11 — present when this row represents a single
   *  TaskOccurrence rather than the bare Task. The action callbacks
   *  receive the row's `id`; the caller routes to occurrence APIs
   *  iff `occurrenceId` is set, else to legacy task APIs. */
  occurrenceId?: string;
  /** Latest Shift tags attached to this task. Rendered on settled rows
   *  (done / deferred / archived) so the user sees *why* at a glance. */
  tags?: string[];
}

interface RailShape {
  id: string;
  name: string;
  subtitle?: string;
  color: RailColor;
  start: string; // HH:MM
  end: string; // HH:MM
}

interface Props {
  rail: RailShape;
  /** Time-based: the rail's window contains `now`. Drives terracotta
   *  strip + "CURRENT RAIL" chip + always-visible action bars on
   *  pending rows. */
  isCurrent: boolean;
  tasks: TimelineTask[];
  /** Fired when a pending / unmarked row's action button is clicked. */
  onTaskAction?: (taskId: string, action: 'done' | 'defer' | 'archive') => void;
  /** Fired when a settled row's undo button is clicked. */
  onTaskUndo?: (taskId: string) => void;
  /** Click a task row body to open its detail drawer. */
  onTaskOpenDetail?: (taskId: string) => void;
}

export function RailCard({
  rail,
  isCurrent,
  tasks,
  onTaskAction,
  onTaskUndo,
  onTaskOpenDetail,
}: Props) {
  const { t } = useTranslation('today');
  const duration = computeDurationMinutes(rail.start, rail.end);
  const stripColor = isCurrent ? CTA_HEX : RAIL_COLOR_HEX[rail.color];

  return (
    <article
      aria-label={rail.name}
      className={clsx(
        'timeline-card relative overflow-hidden rounded-[8px]',
        isCurrent ? 'bg-cta-soft/50 ring-1 ring-inset ring-cta/30' : 'bg-surface-1',
      )}
    >
      <span
        aria-hidden
        className={clsx(
          'absolute inset-y-0 left-0 w-1',
          isCurrent && 'w-1.5',
        )}
        style={{ background: stripColor }}
      />

      <div className="relative flex flex-col gap-1.5 px-4 py-3 pl-5">
        <header className="flex items-baseline justify-between gap-4">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h3
              className={clsx(
                'break-words text-[13px] font-semibold [overflow-wrap:anywhere]',
                isCurrent ? 'text-ink-primary' : 'text-ink-secondary',
              )}
            >
              {rail.name}
            </h3>
            {isCurrent && <CurrentRailChip />}
          </div>

          <span className="shrink-0 text-xs tabular-nums text-ink-tertiary">
            {formatDuration(duration)}
          </span>
        </header>

        {rail.subtitle && (
          <p
            className={clsx(
              'text-sm',
              isCurrent ? 'text-ink-secondary' : 'text-ink-tertiary',
            )}
          >
            {rail.subtitle}
          </p>
        )}

        {tasks.length === 0 ? (
          <p className="text-xs text-ink-tertiary">
            {t('planning.emptySlot')}
          </p>
        ) : (
          <ul className="flex flex-col">
            {tasks.map((task, i) => (
              <TaskRow
                key={task.id}
                task={task}
                railColor={rail.color}
                isCurrent={isCurrent}
                isFirst={i === 0}
                {...(onTaskAction && {
                  onAction: (a) => onTaskAction(task.id, a),
                })}
                {...(onTaskUndo && { onUndo: () => onTaskUndo(task.id) })}
                {...(onTaskOpenDetail && {
                  onOpenDetail: () => onTaskOpenDetail(task.id),
                })}
              />
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

// ------------------------------------------------------------------
// Per-task row.
// ------------------------------------------------------------------

function TaskRow({
  task,
  railColor,
  isCurrent,
  isFirst,
  onAction,
  onUndo,
  onOpenDetail,
}: {
  task: TimelineTask;
  railColor: RailColor;
  isCurrent: boolean;
  isFirst: boolean;
  onAction?: (action: 'done' | 'defer' | 'archive') => void;
  onUndo?: () => void;
  onOpenDetail?: () => void;
}) {
  const { t } = useTranslation('today');
  const isPending = task.state === 'pending';
  const isUnmarked = task.state === 'unmarked';
  const isDone = task.state === 'done';
  const isDeferred = task.state === 'deferred';
  const isArchived = task.state === 'archived';
  const settled = isDone || isDeferred || isArchived;

  const hatching = rowHatching(task.state, railColor);

  return (
    <li
      className={clsx(
        'timeline-entry group/row relative grid items-center gap-x-3 gap-y-1 py-1',
        !isFirst && 'border-t border-hairline/30',
        isDone && 'opacity-70',
        isArchived && 'opacity-60',
      )}
      style={{ ['--hatch' as string]: hatching?.color }}
    >
      {hatching && (
        <span
          aria-hidden
          className={clsx(
            'pointer-events-none absolute inset-0',
            hatching.kind === 'unmarked' ? 'hatch-unmarked' : 'hatch-skipped',
          )}
        />
      )}

      <button type="button" onClick={onOpenDetail} disabled={!onOpenDetail} title={task.title}
        className="relative flex min-w-0 items-center gap-2 rounded-sm py-1 text-left">
        <StateGlyph state={task.state} color={railColor} />
        <span className="min-w-0 flex-1">
          {task.parentTitle && (
            <span className="block truncate text-[10px] leading-tight text-ink-tertiary">
              {task.parentTitle}
            </span>
          )}
          <span
            className={clsx(
              'block truncate text-sm',
              isDone &&
                'text-ink-tertiary line-through decoration-ink-tertiary/40',
              isArchived &&
                'text-ink-tertiary line-through decoration-ink-tertiary/40',
              (isDeferred || isUnmarked) && 'text-ink-tertiary',
              (isPending || (isPending && isCurrent)) && 'text-ink-primary',
            )}
          >
            {task.title}
          </span>
        </span>
        <RowStateLabel state={task.state} />
      </button>

      <TaskBadges task={task} />

      {task.tags && task.tags.length > 0 && settled && (
        <div className="relative flex flex-wrap items-center gap-1">
          {task.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-sm bg-surface-2 px-1.5 py-0.5 font-mono text-2xs tabular-nums text-ink-tertiary"
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      {/* Unmarked = pending + past time. Same decision ("what happened
          to this task?") as pending, just retroactive; reuse the full
          action bar. Unmarked rows keep the bar always-visible so the
          user doesn't miss it. */}
      {(isPending || isUnmarked) && (
        <ActionRow
          alwaysVisible={isCurrent || isUnmarked}
          onAction={onAction}
        />
      )}
      {isDeferred && <UndoRow label={t('railCard.undoLater')} onClick={onUndo} />}
      {isArchived && <UndoRow label={t('railCard.unarchive')} onClick={onUndo} />}
      {isDone && <UndoRow label={t('railCard.undoDone')} onClick={onUndo} />}
    </li>
  );
}

function TaskBadges({ task }: { task: TimelineTask }) {
  const { t } = useTranslation('today');
  const anything =
    task.isAutoTask ||
    task.subItemsTotal > 0 ||
    task.hasNote ||
    task.milestonePercent != null;
  if (!anything) return null;
  return (
    <div className="relative flex flex-wrap items-center gap-1.5 pl-5 text-ink-tertiary">
      {task.isAutoTask && (
        <span className="rounded-sm bg-surface-2 px-1.5 py-0.5 font-mono text-2xs uppercase tracking-widest">
          {t('planning.habit')}
        </span>
      )}
      {task.subItemsTotal > 0 && (
        <span className="font-mono text-2xs tabular-nums">
          {t('railCard.subItems', {
            done: task.subItemsDone,
            total: task.subItemsTotal,
          })}
        </span>
      )}
      {task.hasNote && task.note ? (
        <NoteHoverPopover note={task.note} side="top" align="start">
          <span
            tabIndex={0}
            className="cursor-help rounded-sm font-mono text-2xs uppercase tracking-widest transition hover:text-ink-primary focus:outline-none focus-visible:text-ink-primary"
          >
            {t('railCard.note')}
          </span>
        </NoteHoverPopover>
      ) : task.hasNote ? (
        <span className="font-mono text-2xs uppercase tracking-widest">
          {t('railCard.note')}
        </span>
      ) : null}
      {task.milestonePercent != null && (
        <span className="font-mono text-2xs tabular-nums">
          {formatNumber(task.milestonePercent / 100, { style: 'percent' })}
        </span>
      )}
    </div>
  );
}

// State glyph — replaces the v0.3 "card-wide state" treatment. Sits
// flush-left of the task title.
function StateGlyph({
  state,
  color,
}: {
  state: TimelineTaskState;
  color: RailColor;
}) {
  if (state === 'done') {
    return (
      <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-ink-primary/10 text-ink-tertiary">
        <Check className="h-2.5 w-2.5" strokeWidth={2.4} />
      </span>
    );
  }
  if (state === 'deferred') {
    return (
      <ArrowUpRight
        aria-hidden
        className="h-3.5 w-3.5 shrink-0 text-ink-tertiary"
        strokeWidth={1.8}
      />
    );
  }
  if (state === 'archived') {
    return (
      <Archive
        aria-hidden
        className="h-3 w-3 shrink-0 text-ink-tertiary"
        strokeWidth={1.8}
      />
    );
  }
  if (state === 'unmarked') {
    return (
      <span
        aria-hidden
        className="inline-block h-2 w-2 shrink-0 rounded-sm ring-1 ring-ink-tertiary/40"
      />
    );
  }
  // pending — rail-colored dot
  return (
    <span
      aria-hidden
      className="inline-block h-2 w-2 shrink-0 rounded-sm"
      style={{ background: RAIL_COLOR_HEX[color] }}
    />
  );
}

function RowStateLabel({ state }: { state: TimelineTaskState }) {
  const { t } = useTranslation('today');
  if (state === 'pending' || state === 'done') return null;
  const label = t(state === 'deferred' ? 'planning.deferred'
    : state === 'archived' ? 'planning.archived' : 'planning.unmarked');
  return (
    <span className="shrink-0 font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
      {label}
    </span>
  );
}

// ------------------------------------------------------------------
// Reusable sub-parts.
// ------------------------------------------------------------------

function CurrentRailChip() {
  const { t } = useTranslation('today');
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-cta">
      <span className="size-1.5 rounded-full bg-cta" />
      {t('planning.current')}
    </span>
  );
}

function ActionRow({
  alwaysVisible,
  onAction,
}: {
  alwaysVisible: boolean;
  onAction?: (action: 'done' | 'defer' | 'archive') => void;
}) {
  const { t } = useTranslation('today');
  return (
    <div
      className={clsx(
        'entry-actions relative flex flex-wrap items-center gap-1 transition duration-150',
        alwaysVisible
          ? 'opacity-100'
          : 'opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100',
      )}
    >
      <ActionButton
        variant="primary"
        icon={Check}
        label={t('actions.done')}
        onClick={(e) => {
          e.stopPropagation();
          onAction?.('done');
        }}
      />
      <ActionButton
        icon={Clock}
        label={t('actions.later')}
        onClick={(e) => {
          e.stopPropagation();
          onAction?.('defer');
        }}
      />
      <ActionButton
        icon={Archive}
        label={t('actions.archive')}
        onClick={(e) => {
          e.stopPropagation();
          onAction?.('archive');
        }}
      />
    </div>
  );
}

function UndoRow({ label, onClick }: { label: string; onClick?: () => void }) {
  return (
    <div className="entry-actions relative flex items-center gap-2 opacity-0 transition group-hover/row:opacity-100 group-focus-within/row:opacity-100">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClick?.();
        }}
        className="rounded-sm px-2.5 py-1 text-xs font-medium text-ink-tertiary transition hover:bg-surface-2 hover:text-ink-secondary"
      >
        {label}
      </button>
    </div>
  );
}

function ActionButton({
  variant = 'default',
  icon: Icon,
  label,
  onClick,
}: {
  variant?: 'default' | 'primary' | 'terracotta';
  icon: typeof Check;
  label: string;
  onClick?: (e: React.MouseEvent) => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium transition',
        variant === 'primary' &&
          'bg-ink-primary text-surface-0 hover:bg-ink-secondary',
        variant === 'default' &&
          'text-ink-secondary hover:bg-surface-2 hover:text-ink-primary',
        variant === 'terracotta' &&
          'border border-cta/40 text-cta hover:bg-cta hover:text-cta-foreground',
      )}
    >
      <Icon className="h-3.5 w-3.5" strokeWidth={1.8} />
      <span>{label}</span>
    </button>
  );
}

// ------------------------------------------------------------------
// Helpers.
// ------------------------------------------------------------------

function computeDurationMinutes(start: string, end: string) {
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  const delta = (eh! - sh!) * 60 + (em! - sm!);
  return delta <= 0 ? delta + 1440 : delta;
}

function formatDuration(mins: number) {
  return formatNumber(mins, { style: 'unit', unit: 'minute', unitDisplay: 'short' });
}

function rowHatching(
  state: TimelineTaskState,
  color: RailColor,
): { kind: 'unmarked' | 'skipped'; color: string } | undefined {
  if (state === 'unmarked') {
    return { kind: 'unmarked', color: RAIL_COLOR_STEP_4[color] };
  }
  if (state === 'deferred' || state === 'archived') {
    return { kind: 'skipped', color: RAIL_COLOR_STEP_6[color] };
  }
  return undefined;
}
