import { useEffect, useMemo, useState } from 'react';
import { clsx } from 'clsx';
import { Check } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import {
  toIsoDate,
  useStore,
  type Rail,
  type Task,
  type TaskOccurrence,
} from '@dayrail/core';
import { useResolvedTemplateKey } from '@/lib/useResolvedTemplate';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from './primitives/Popover';
import { RAIL_COLOR_HEX } from './railColors';
import { RailPicker } from './RailPicker';

// ERD §5.5.2 — schedule popover with two mutually exclusive modes:
//   A · Bind to a Rail on the chosen date (default)
//   B · Free time window (backed by an AdhocEvent)
//
// Mode A narrows the Rail list to the Template that resolves for the
// selected date (CalendarRule → weekday heuristic). Rails from other
// Templates are still reachable via the fallback group at the bottom
// for users who want to pin across templates without editing rules
// first.
//
// ERD §10.6 — when `occurrence` is set the popover schedules THAT
// occurrence (rail mode only; occurrences have no free-time mode) via
// scheduleTaskOccurrence. Passing only the parent task for an
// occurrence row is a hard error path: core's scheduleTaskToRail
// throws on occurrence-managed tasks.

type Mode = 'rail' | 'free';

interface Props {
  task: Task;
  /** §10.6 — set when the trigger row represents a TaskOccurrence.
   *  Confirm / clear then write the occurrence's slot, never Task.slot. */
  occurrence?: TaskOccurrence;
  side?: 'bottom' | 'left';
  children: React.ReactNode; // the trigger (an icon button)
}

export function SchedulePopover({ task, occurrence, children, side = 'bottom' }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        side={side}
        align={side === 'left' ? 'center' : 'end'}
        sideOffset={8}
        collisionPadding={12}
        className="max-h-[var(--radix-popover-content-available-height)] w-[340px] max-w-[var(--radix-popover-content-available-width)] overflow-y-auto p-0 max-[460px]:!p-0"
      >
        {open && (
          <Body
            task={task}
            {...(occurrence !== undefined && { occurrence })}
            onDone={() => setOpen(false)}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

function Body({
  task,
  occurrence,
  onDone,
}: {
  task: Task;
  occurrence?: TaskOccurrence;
  onDone: () => void;
}) {
  const { t } = useTranslation('tasks');
  const railsMap = useStore((s) => s.rails);
  const templatesMap = useStore((s) => s.templates);
  const adhocsMap = useStore((s) => s.adhocEvents);
  const scheduleTaskToRail = useStore((s) => s.scheduleTaskToRail);
  const scheduleTaskFreeTime = useStore((s) => s.scheduleTaskFreeTime);
  const unscheduleTask = useStore((s) => s.unscheduleTask);
  const scheduleTaskOccurrence = useStore((s) => s.scheduleTaskOccurrence);

  const isOccurrence = occurrence !== undefined;

  const currentAdhoc = useMemo(
    () =>
      isOccurrence
        ? undefined
        : Object.values(adhocsMap).find(
            (a) => a.taskId === task.id && a.status === 'active',
          ),
    [adhocsMap, task.id, isOccurrence],
  );

  // Seed form defaults: prefer current state, else today + common slot.
  const currentSlot = isOccurrence ? occurrence.slot : task.slot;
  const initialDate =
    currentSlot?.date ?? currentAdhoc?.date ?? toIsoDate(new Date());
  const initialMode: Mode =
    isOccurrence || currentSlot ? 'rail' : currentAdhoc ? 'free' : 'rail';
  const initialRailId = currentSlot?.railId ?? '';
  const initialStart = currentAdhoc?.startMinutes ?? 9 * 60;
  const initialDuration = currentAdhoc?.durationMinutes ?? 60;

  const [date, setDate] = useState(initialDate);
  const [mode, setMode] = useState<Mode>(initialMode);
  const [railId, setRailId] = useState(initialRailId);
  const [startMin, setStartMin] = useState(initialStart);
  const [endMin, setEndMin] = useState(initialStart + initialDuration);

  // ERD §6.7.9 — the date decides the template; the rail list is scoped
  // to it (shown explicitly below). When no template resolves for the
  // date we fall back to all rails grouped.
  const resolvedTemplateKey = useResolvedTemplateKey(date);

  const allRails = useMemo(
    () =>
      Object.values(railsMap).sort(
        (a, b) => a.startMinutes - b.startMinutes,
      ),
    [railsMap],
  );
  const railsInScope = useMemo(
    () =>
      resolvedTemplateKey
        ? allRails.filter((r) => r.templateKey === resolvedTemplateKey)
        : allRails,
    [allRails, resolvedTemplateKey],
  );

  // If a date change moves the day to a different template, the
  // previously-picked rail no longer belongs — clear it so the user
  // can't confirm a rail that won't fire on that day.
  useEffect(() => {
    if (mode !== 'rail' || !railId || !resolvedTemplateKey) return;
    const r = railsMap[railId];
    if (r && r.templateKey !== resolvedTemplateKey) setRailId('');
  }, [resolvedTemplateKey, railId, mode, railsMap]);

  const canConfirm =
    mode === 'rail'
      ? Boolean(date) && railsInScope.some((rail) => rail.id === railId)
      : Boolean(date) && endMin > startMin;

  const handleConfirm = async () => {
    if (!canConfirm) return;
    if (isOccurrence) {
      // §10.6 — the occurrence owns its slot; scheduleTaskToRail would
      // throw on an occurrence-managed task.
      await scheduleTaskOccurrence(occurrence.id, {
        cycleId: `cycle-${date}`,
        date,
        railId,
      });
    } else if (mode === 'rail') {
      // v0.3 will add a proper cycleId lookup from CalendarRule; for
      // v0.2 we stamp a date-scoped ambient id so the field has
      // something deterministic.
      await scheduleTaskToRail(task.id, {
        cycleId: `cycle-${date}`,
        date,
        railId,
      });
    } else {
      await scheduleTaskFreeTime(task.id, {
        date,
        startMinutes: startMin,
        durationMinutes: endMin - startMin,
      });
    }
    onDone();
  };

  const handleUnschedule = async () => {
    if (isOccurrence) {
      await scheduleTaskOccurrence(occurrence.id, null);
    } else {
      await unscheduleTask(task.id);
    }
    onDone();
  };

  const isScheduled = Boolean(currentSlot) || Boolean(currentAdhoc);
  const headerTitle = isOccurrence
    ? occurrence.label?.trim() || task.title
    : task.title;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void handleConfirm();
      }}
      className="flex flex-col"
    >
      <header className="flex flex-col gap-0.5 border-b border-hairline/40 px-4 py-3">
        <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
          {t('schedulePopover.title')}
        </span>
        <span className="truncate text-sm text-ink-primary">{headerTitle}</span>
        {isOccurrence && headerTitle !== task.title && (
          <span className="truncate text-xs text-ink-tertiary">
            {t('schedulePopover.splitOf', { title: task.title })}
          </span>
        )}
      </header>

      <div className="flex flex-col gap-4 px-4 py-4">
        <Field label={t('schedulePopover.date')}>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full min-w-0 rounded-md border border-hairline/60 bg-surface-0 px-2 py-1.5 text-sm text-ink-primary outline-none transition focus:border-ink-secondary"
          />
        </Field>

        <Field label={t('schedulePopover.slot')}>
          {/* §10.6 — occurrences schedule onto rails only (no free-time
              mode), so the mode picker is hidden for occurrence rows. */}
          {!isOccurrence && <ModePicker value={mode} onChange={setMode} />}

          {mode === 'rail' ? (
            <div className="mt-2 flex flex-col gap-2">
              {resolvedTemplateKey && (
                <p className="text-2xs text-ink-tertiary">
                  {/* The template name (user data) is the component's own
                      child, not an interpolated value, so it renders verbatim. */}
                  <Trans
                    t={t}
                    i18nKey="schedulePopover.templateByDate"
                    components={{
                      name: (
                        <span className="text-ink-secondary">
                          {templatesMap[resolvedTemplateKey]?.name ??
                            resolvedTemplateKey}
                        </span>
                      ),
                    }}
                  />
                </p>
              )}
              <RailPicker
                rails={railsInScope}
                templates={templatesMap}
                value={railId}
                onChange={setRailId}
                flat={!!resolvedTemplateKey}
                usageDate={date}
                className="w-full"
              />
              {railsInScope.length === 0 && (
                <p className="text-xs text-ink-tertiary">
                  {resolvedTemplateKey
                    ? t('schedulePopover.noRailsInTemplate')
                    : t('schedulePopover.noRails')}
                </p>
              )}
              {railId && (
                <RailPreview railId={railId} rails={Object.values(railsMap)} />
              )}
            </div>
          ) : (
            <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 max-[390px]:grid-cols-1">
              <input
                type="time"
                value={minutesToHHMM(startMin)}
                onChange={(e) => setStartMin(hhmmToMinutes(e.target.value))}
                className="w-full min-w-0 rounded-md border border-hairline/60 bg-surface-0 px-2 py-1.5 text-sm text-ink-primary outline-none transition focus:border-ink-secondary"
              />
              <span className="justify-self-center text-ink-tertiary max-[390px]:rotate-90">→</span>
              <input
                type="time"
                value={minutesToHHMM(endMin)}
                onChange={(e) => setEndMin(hhmmToMinutes(e.target.value))}
                className="w-full min-w-0 rounded-md border border-hairline/60 bg-surface-0 px-2 py-1.5 text-sm text-ink-primary outline-none transition focus:border-ink-secondary"
              />
            </div>
          )}
        </Field>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline/40 px-4 py-3">
        {isScheduled ? (
          <button
            type="button"
            onClick={() => void handleUnschedule()}
            className="text-xs text-ink-tertiary transition hover:text-ink-secondary"
          >
            {t('schedulePopover.unschedule')}
          </button>
        ) : (
          <span />
        )}
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onDone}
            className="rounded-md px-3 py-1.5 text-sm text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary"
          >
            {t('schedulePopover.cancel')}
          </button>
          <button
            type="submit"
            disabled={!canConfirm}
            className={clsx(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition',
              canConfirm
                ? 'bg-ink-primary text-surface-0 hover:bg-ink-secondary'
                : 'cursor-not-allowed bg-surface-2 text-ink-tertiary',
            )}
          >
            <Check className="h-3.5 w-3.5" strokeWidth={2} />
            {t('schedulePopover.confirm')}
          </button>
        </div>
      </footer>
    </form>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  side?: 'bottom' | 'left';
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
        {label}
      </span>
      {children}
    </label>
  );
}

function ModePicker({
  value,
  onChange,
}: {
  value: Mode;
  onChange: (m: Mode) => void;
}) {
  const { t } = useTranslation('tasks');
  const opts: Array<{ key: Mode; label: string }> = [
    { key: 'rail', label: t('schedulePopover.modeRail') },
    { key: 'free', label: t('schedulePopover.modeFree') },
  ];
  return (
    <div className="flex gap-2 max-[360px]:flex-col">
      {opts.map((o) => {
        const selected = value === o.key;
        return (
          <button
            key={o.key}
            type="button"
            onClick={() => onChange(o.key)}
            className={clsx(
              'flex min-w-0 flex-1 items-center gap-2 rounded-md border px-3 py-2 text-left transition max-[460px]:gap-1 max-[460px]:px-1.5',
              selected
                ? 'border-ink-primary bg-surface-2'
                : 'border-hairline/60 bg-surface-0 hover:border-hairline',
            )}
          >
            <span
              aria-hidden
              className={clsx(
                'h-3 w-3 shrink-0 rounded-full border',
                selected
                  ? 'border-ink-primary bg-ink-primary'
                  : 'border-hairline/80',
              )}
            />
            <span className="text-sm text-ink-primary">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function RailPreview({
  railId,
  rails,
}: {
  railId: string;
  rails: Rail[];
}) {
  const rail = rails.find((r) => r.id === railId);
  if (!rail) return null;
  return (
    <div className="mt-2 flex items-center gap-2 rounded-md bg-surface-1 px-2.5 py-1.5">
      <span
        aria-hidden
        className="h-3 w-1 rounded-sm"
        style={{ background: RAIL_COLOR_HEX[rail.color] }}
      />
      <span className="font-mono text-xs tabular-nums text-ink-secondary">
        {minutesToHHMM(rail.startMinutes)}–
        {minutesToHHMM(rail.startMinutes + rail.durationMinutes)}
      </span>
      <span className="truncate text-sm text-ink-primary">{rail.name}</span>
    </div>
  );
}

function minutesToHHMM(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}
