import { useEffect, useState } from 'react';
import { clsx } from 'clsx';
import { Check, Plus, X, Pencil } from 'lucide-react';
import * as RadixHoverCard from '@radix-ui/react-hover-card';
import { useTranslation } from 'react-i18next';
import { Popover, PopoverContent, PopoverTrigger } from './primitives/Popover';
import type { TemplateKey } from '@/data/sampleTemplate';
import type { RailColor } from '@/data/sample';
import type {
  CalendarAgendaItem,
  ExternalEvent,
  UserDayNote,
} from '@dayrail/core';
import { RAIL_COLOR_HEX, RAIL_COLOR_STEP_3 } from './railColors';
import { ExternalEventChip } from './ExternalEventChip';
import { useIme } from '@/lib/ime';
import { useIntlLocale } from '@/i18n';
import { dateTimeFormat, isoDateToLocal } from '@/i18n/format';

// Individual day cell on the Calendar month grid (ERD §5.4 F4).
//  · Background tinted with the applied Template.color at ~12% opacity
//    (step-9 with alpha is a cheap substitute for the step-2 the ERD
//    calls for without wiring a second palette map).
//  · Date number + weekday abbreviation (from Intl), Mono, step-11.
//  · Overridden days wear a small bronze dot in the top-right.
//  · Ad-hoc events show up as small colored dots on the top-left.
//  · Today has a 2 px inset ring in ink-primary (G2 whitelist: border
//    used as a date marker, not as a structural separator — kept
//    deliberately restrained, no terracotta per G1).

export interface DayCellAdhoc {
  id: string;
  /** `HH:MM`-formatted start time; used for the inline label. */
  startLabel: string;
  /** `HH:MM–HH:MM` for tooltips / full title. */
  rangeLabel: string;
  name: string;
  color: RailColor;
  /** True when this Ad-hoc backs a Task's free-time schedule —
   *  drawer shows it read-only since deletion must go through
   *  `unscheduleTask` instead. */
  isTaskBacked: boolean;
}

export interface DayCellTemplateChoice {
  key: TemplateKey;
  label: string;
  color: RailColor;
}

interface Props {
  date: string;
  inMonth: boolean;
  weekday: number;
  dayNum: number;
  isToday: boolean;
  /** Currently applied template key for this date (after CalendarRule
   *  resolution + weekday heuristic fallback). Nullable for the rare
   *  "no template exists at all" edge case during first boot. */
  templateKey: TemplateKey | null;
  /** Whether the active template came from an explicit rule (single-
   *  date in v0.2; date-range / cycle in v0.3) rather than the
   *  heuristic — drives the overridden dot. */
  overridden: boolean;
  templateChoices: DayCellTemplateChoice[];
  adhocs: DayCellAdhoc[];
  agendaItems: CalendarAgendaItem[];
  /** ERD §14 — holiday + user-note ExternalEvents rendered as chips
   *  in the cell footer (below the template badge). */
  externalEvents: ExternalEvent[];
  /** ERD §14.3 — user notes for this date (passed through alongside
   *  externalEvents so the popover's editor has the underlying entity
   *  ids, not just the chip mapping). */
  userNotes: UserDayNote[];
  onOverride: (date: string, tpl: TemplateKey) => void;
  onClearOverride: (date: string) => void;
  onCreateAdhoc: (
    date: string,
    opts: { name: string; startMinutes: number; durationMinutes: number },
  ) => void;
  onDeleteAdhoc: (id: string) => void;
  onUpsertNote: (
    date: string,
    opts: { id?: string; label: string; color?: RailColor },
  ) => void;
  onDeleteNote: (id: string) => void;
  onOpenAgendaItem: (item: CalendarAgendaItem) => void;
}

// 2024-01-07 is a Sunday: `weekday` 0..6 (Sun..Sat) maps onto 7..13.
const SUNDAY_REF = { y: 2024, m: 0, d: 7 };

/** Weekday name for `weekday` 0..6 (Sun..Sat), taken from Intl's
 *  `formatToParts` (ERD §9.7: no hand-written weekday tables). */
export function weekdayName(
  weekday: number,
  width: 'narrow' | 'short' | 'long',
  locale: string,
): string {
  const ref = new Date(SUNDAY_REF.y, SUNDAY_REF.m, SUNDAY_REF.d + weekday);
  const parts = dateTimeFormat({ weekday: width }, locale).formatToParts(ref);
  return parts.find((p) => p.type === 'weekday')?.value ?? '';
}

/** Day-of-month digits only ("16", not zh-CN's "16日"). */
function dayNumberLabel(isoDate: string, locale: string): string {
  const parts = dateTimeFormat({ day: 'numeric' }, locale).formatToParts(
    isoDateToLocal(isoDate),
  );
  return parts.find((p) => p.type === 'day')?.value ?? '';
}

export function CalendarDayCell({
  date,
  inMonth,
  weekday,
  isToday,
  templateKey,
  overridden,
  templateChoices,
  adhocs,
  agendaItems,
  externalEvents,
  userNotes,
  onOverride,
  onClearOverride,
  onCreateAdhoc,
  onDeleteAdhoc,
  onUpsertNote,
  onDeleteNote,
  onOpenAgendaItem,
}: Props) {
  const { t } = useTranslation('calendar');
  const locale = useIntlLocale();
  const [open, setOpen] = useState(false);
  const [adhocFormOpen, setAdhocFormOpen] = useState(false);
  const [noteFormOpen, setNoteFormOpen] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  // Reset transient editor state when the popover closes so reopening
  // a different cell starts clean.
  useEffect(() => {
    if (!open) {
      setNoteFormOpen(false);
      setEditingNoteId(null);
      setAdhocFormOpen(false);
    }
  }, [open]);
  const template = templateChoices.find((t) => t.key === templateKey);
  const templateHex = template ? RAIL_COLOR_HEX[template.color] : undefined;
  // v0.8.1.x visual refinement: cell tint moved from step-4 → step-3
  // (much paler) and the redundant left strip + top border + solid
  // step-9 template badge are dropped. Template identity is conveyed
  // by the gentle tint plus a small dot prefix on the badge text;
  // the cell no longer reads as a 90s-spreadsheet heatmap.
  const templateTint = template ? RAIL_COLOR_STEP_3[template.color] : undefined;

  // ERD §14 — hover preview. Cell shows at most 1 chip + `+N`; the
  // hover card surfaces the full list. Single-chip days also benefit
  // because the chip itself may be width-truncated (e.g. `调休·春…`)
  // — the popover restores the full label. The card auto-suppresses
  // when the editor popover is open (`open` controlled) so the two
  // overlays never stack.
  const hasEvents = externalEvents.length > 0;
  const hoverDisabled = !hasEvents || !inMonth;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <RadixHoverCard.Root
        openDelay={300}
        closeDelay={120}
        open={hoverDisabled || open ? false : undefined}
      >
      <RadixHoverCard.Trigger asChild>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={clsx(
            // Cell height was 104px before §14 chips landed; bumped to
            // 128px so a typical "user note + holiday + observance"
            // stack fits above the template badge without truncation
            // (the screenshot bug 端午节 + WORKDAY overflowing the cell).
            'relative flex h-[128px] w-full flex-col items-start gap-1.5 overflow-hidden rounded-md p-2 pt-[10px] text-left transition',
            'hover:brightness-95',
            !inMonth && 'opacity-45',
            isToday && 'ring-2 ring-inset ring-ink-primary/70',
          )}
          style={{
            background: templateTint,
          }}
        >
          {/* Left color strip / top border edge: removed in v0.8.1.x.
              The pale tint + the dot-prefixed badge below already
              identify the template; the strip + border were a third
              redundant cue and made the grid feel saturated. */}
          {/* Top row: weekday label + OVR dot / ad-hoc dots */}
          <div className="flex w-full items-start justify-between gap-1">
            <div className="flex flex-col items-start leading-tight">
              <span
                className={clsx(
                  'font-mono text-2xs uppercase tracking-widest',
                  inMonth ? 'text-ink-tertiary' : 'text-ink-tertiary/60',
                )}
              >
                {weekdayName(weekday, 'short', locale)}
              </span>
              <span
                className={clsx(
                  'font-mono text-lg tabular-nums',
                  isToday ? 'font-medium text-ink-primary' : 'text-ink-primary',
                )}
              >
                {dayNumberLabel(date, locale)}
              </span>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1 pt-0.5">
              {overridden && (
                <span
                  aria-hidden
                  title="overridden from the weekday default"
                  className="h-1.5 w-1.5 rounded-full bg-cta"
                />
              )}
              {adhocs.slice(0, 3).map((a) => (
                <span
                  key={a.id}
                  title={`${a.rangeLabel} · ${a.name}`}
                  aria-hidden
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ background: RAIL_COLOR_HEX[a.color] }}
                />
              ))}
            </div>
          </div>

          {/* Bottom: agenda + external context + template label. */}
          <div className="mt-auto flex w-full flex-col items-start gap-0.5">
            {agendaItems.slice(0, 3).map((item) => (
              <AgendaRow key={item.id} item={item} compact />
            ))}
            {agendaItems.length > 3 && (
              <span className="font-mono text-2xs text-ink-tertiary">
                +{agendaItems.length - 3}
              </span>
            )}
            {/* ERD §14 — external event chips (holidays / observances /
                user notes / makeup workdays). Rendered above the
                template badge. Layout: at most ONE chip visible
                inline + `+N` count for the rest; click the cell to
                open the popover, which lists every event in full
                (NonEditableContextRow at top for holidays/observances/
                makeup, 备注 section below for user notes). The cell
                is a glance surface, not a list — vertical real estate
                is the constraint, and a single chip + count is the
                most stable layout regardless of how many events the
                day carries.
                Ordering is set by `selectExternalEventsOn` (user-notes
                first → holidays/observances → makeup), so the visible
                chip is always the most-personally-relevant one. */}
            {externalEvents.length > 0 && externalEvents[0] && (
              <div className="flex w-full min-w-0 flex-nowrap items-center gap-1 overflow-hidden">
                <ExternalEventChip
                  event={externalEvents[0]}
                  shape="badge"
                  className="min-w-0 max-w-full truncate"
                />
                {externalEvents.length > 1 && (
                  <span className="shrink-0 font-mono text-2xs text-ink-tertiary">
                    +{externalEvents.length - 1}
                  </span>
                )}
              </div>
            )}
            {/* Template badge: dot + text rather than the previous
                solid step-9 pill. The dot carries the template's
                color identity, the text reads it out, and the
                surrounding cell tint reinforces both — without the
                heavy filled-button vibe. */}
            <span
              className={clsx(
                'inline-flex max-w-full items-center gap-1 text-[11px] font-medium',
                !inMonth && 'opacity-60',
              )}
              style={{ color: 'rgb(var(--ink-secondary))' }}
            >
              {templateHex && (
                <span
                  aria-hidden
                  className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ background: templateHex }}
                />
              )}
              <span className="truncate" title={template?.label ?? templateKey ?? undefined}>
                {template?.label ?? templateKey ?? '—'}
              </span>
            </span>
          </div>
        </button>
      </PopoverTrigger>
      </RadixHoverCard.Trigger>

      {/* Hover preview — full event list, no editor controls. Click
          (or focus + Enter) still opens the editor PopoverContent
          below. */}
      <RadixHoverCard.Portal>
        <RadixHoverCard.Content
          side="top"
          align="start"
          sideOffset={6}
          className={clsx(
            'z-50 flex flex-col gap-2 rounded-md bg-surface-1 p-3 text-ink-primary',
            'shadow-[0_0_0_0.5px_theme(colors.hairline),0_8px_24px_-12px_rgba(0,0,0,0.18)]',
            'outline-none',
            'data-[state=open]:animate-[popoverIn_160ms_cubic-bezier(0.22,0.61,0.36,1)]',
          )}
          style={{ maxWidth: 280 }}
        >
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
              {date}
            </span>
            <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
              {weekdayName(weekday, 'short', locale)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {externalEvents.map((ev, i) => (
              <ExternalEventChip
                key={`hover-${ev.sourceId}-${i}`}
                event={ev}
                shape="badge"
              />
            ))}
          </div>
        </RadixHoverCard.Content>
      </RadixHoverCard.Portal>
      </RadixHoverCard.Root>

      <PopoverContent align="start" sideOffset={4} className="w-[220px] p-1">
        {/* ERD §14 — read-only context line. Surfaces the day's
            holidays / observances / makeup-workdays (everything
            non-editable) so the popover reads as a complete day
            summary, not just an editor for what the user can change. */}
        <NonEditableContextRow events={externalEvents} />

        <div className="flex items-baseline justify-between px-3 pb-1 pt-1.5">
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            Day template
          </span>
          <span className="font-mono text-2xs tabular-nums text-ink-tertiary">
            {date.slice(5)}
          </span>
        </div>
        <ul className="flex flex-col">
          {templateChoices.map((t) => {
            const active = t.key === templateKey;
            return (
              <li key={t.key}>
                <button
                  type="button"
                  onClick={() => {
                    onOverride(date, t.key);
                    setOpen(false);
                  }}
                  className={clsx(
                    'flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm transition',
                    active ? 'bg-surface-2' : 'hover:bg-surface-2',
                  )}
                >
                  <span
                    aria-hidden
                    className="h-3 w-[3px] rounded-sm"
                    style={{ background: RAIL_COLOR_HEX[t.color] }}
                  />
                  <span className="flex-1">{t.label}</span>
                  {active && (
                    <Check className="h-3.5 w-3.5 text-ink-tertiary" strokeWidth={2} />
                  )}
                </button>
              </li>
            );
          })}
        </ul>

        <div className="mx-3 my-1 h-px bg-surface-3" />

        <div className="px-3 pb-1 pt-1.5">
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            {t('dayCell.agenda')}
          </span>
        </div>
        {agendaItems.filter((item) => item.kind !== 'adhoc').length === 0 && (
          <div className="px-3 py-1 text-xs text-ink-tertiary">{t('dayCell.noAgenda')}</div>
        )}
        <ul className="flex flex-col">
          {agendaItems
            .filter((item) => item.kind !== 'adhoc')
            .map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={!item.taskId}
                  onClick={() => {
                    setOpen(false);
                    onOpenAgendaItem(item);
                  }}
                  className="flex w-full rounded-md px-3 py-1 text-left transition enabled:hover:bg-surface-2"
                >
                  <AgendaRow item={item} />
                </button>
              </li>
            ))}
        </ul>

        <div className="mx-3 my-1 h-px bg-surface-3" />

        {/* ERD §14.3 — User day notes editor section. Above ad-hoc
            events because notes are a lighter-weight concept (one-line
            label, no time block) and users add them more often. */}
        <div className="px-3 pb-1 pt-1.5">
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            {t('dayCell.notes')}
          </span>
        </div>
        <ul className="flex flex-col">
          {userNotes.map((note) =>
            editingNoteId === note.id ? (
              <li key={note.id}>
                <UserDayNoteForm
                  initialLabel={note.label}
                  initialColor={note.color}
                  onSubmit={(opts) => {
                    onUpsertNote(date, { id: note.id, ...opts });
                    setEditingNoteId(null);
                  }}
                  onCancel={() => setEditingNoteId(null)}
                  onDelete={() => {
                    onDeleteNote(note.id);
                    setEditingNoteId(null);
                  }}
                />
              </li>
            ) : (
              <li
                key={note.id}
                className="flex items-center gap-2 rounded-md px-3 py-1 hover:bg-surface-2"
              >
                <span
                  aria-hidden
                  className="h-2 w-[2px] shrink-0 rounded-sm"
                  style={{
                    background: note.color
                      ? RAIL_COLOR_HEX[note.color]
                      : 'rgb(var(--ink-tertiary) / 0.4)',
                  }}
                />
                <span className="min-w-0 flex-1 truncate text-xs text-ink-primary">
                  {note.label}
                </span>
                <button
                  type="button"
                  aria-label="Edit note"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingNoteId(note.id);
                  }}
                  className="rounded-sm p-0.5 text-ink-tertiary transition hover:bg-surface-3 hover:text-ink-primary"
                >
                  <Pencil className="h-3 w-3" strokeWidth={1.8} />
                </button>
              </li>
            ),
          )}
        </ul>
        {noteFormOpen ? (
          <UserDayNoteForm
            onSubmit={(opts) => {
              onUpsertNote(date, opts);
              setNoteFormOpen(false);
            }}
            onCancel={() => setNoteFormOpen(false)}
          />
        ) : (
          editingNoteId === null && (
            <button
              type="button"
              onClick={() => setNoteFormOpen(true)}
              className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary"
            >
              <Plus className="h-3 w-3" strokeWidth={1.8} />
              {t('dayCell.addNote')}
            </button>
          )
        )}

        <div className="mx-3 my-1 h-px bg-surface-3" />

        <div className="px-3 pb-1 pt-1.5">
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            Ad-hoc events
          </span>
        </div>
        {adhocs.length === 0 && !adhocFormOpen && (
          <div className="px-3 py-1 text-xs text-ink-tertiary">{t('dayCell.none')}</div>
        )}
        <ul className="flex flex-col">
          {adhocs.map((ad) => (
            <li
              key={ad.id}
              className="flex items-center gap-2 rounded-md px-3 py-1 hover:bg-surface-2"
            >
              <span
                aria-hidden
                className="h-2 w-[2px] shrink-0 rounded-sm"
                style={{ background: RAIL_COLOR_HEX[ad.color] }}
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-xs text-ink-primary">
                  {ad.name}
                </span>
                <span className="font-mono text-2xs tabular-nums text-ink-tertiary">
                  {ad.rangeLabel}
                </span>
              </span>
              {ad.isTaskBacked ? (
                <span
                  title={t('dayCell.taskBackedHint')}
                  className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary/70"
                >
                  task
                </span>
              ) : (
                <button
                  type="button"
                  aria-label="Delete event"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteAdhoc(ad.id);
                  }}
                  className="rounded-sm p-0.5 text-ink-tertiary transition hover:bg-surface-3 hover:text-ink-primary"
                >
                  <X className="h-3 w-3" strokeWidth={1.8} />
                </button>
              )}
            </li>
          ))}
        </ul>

        {adhocFormOpen ? (
          <AdhocForm
            onSubmit={(opts) => {
              onCreateAdhoc(date, opts);
              setAdhocFormOpen(false);
            }}
            onCancel={() => setAdhocFormOpen(false)}
          />
        ) : (
          <button
            type="button"
            onClick={() => setAdhocFormOpen(true)}
            className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary"
          >
            <Plus className="h-3 w-3" strokeWidth={1.8} />
            {t('dayCell.addEvent')}
          </button>
        )}

        {overridden && (
          <>
            <div className="mx-3 my-1 h-px bg-surface-3" />
            <button
              type="button"
              onClick={() => {
                onClearOverride(date);
                setOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary"
            >
              {t('dayCell.restoreDefault')}
            </button>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

function AgendaRow({
  item,
  compact = false,
}: {
  item: CalendarAgendaItem;
  compact?: boolean;
}) {
  const time = item.startMinutes == null ? null : formatMinutes(item.startMinutes);
  const done = item.status === 'done' || item.status === 'archived';
  return (
    <span className="flex min-w-0 w-full items-center gap-1.5">
      <span
        aria-hidden
        className={clsx(
          'h-1.5 w-1.5 shrink-0 rounded-full',
          item.kind === 'habit'
            ? 'bg-teal-500'
            : item.kind === 'adhoc'
              ? 'bg-slate-400'
              : item.status === 'in-progress'
                ? 'bg-amber-500'
                : 'bg-ink-tertiary/60',
        )}
      />
      {time && (
        <span className="shrink-0 font-mono text-[9px] tabular-nums text-ink-tertiary">
          {time}
        </span>
      )}
      <span
        className={clsx(
          'min-w-0 flex-1 truncate text-ink-secondary',
          compact ? 'text-2xs' : 'text-xs',
          done && 'line-through opacity-60',
        )}
      >
        {item.title}
      </span>
      {!compact && item.kind === 'habit' && (
        <span className="shrink-0 font-mono text-[9px] uppercase tracking-widest text-ink-tertiary">
          habit
        </span>
      )}
    </span>
  );
}

function formatMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function AdhocForm({
  onSubmit,
  onCancel,
}: {
  onSubmit: (opts: {
    name: string;
    startMinutes: number;
    durationMinutes: number;
  }) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation('calendar');
  const [name, setName] = useState('');
  const [start, setStart] = useState('14:00');
  const [end, setEnd] = useState('15:00');
  const ime = useIme();
  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const s = parseHHMM(start);
    const e = parseHHMM(end);
    if (s == null || e == null) return;
    if (e <= s) return;
    onSubmit({
      name: trimmed,
      startMinutes: s,
      durationMinutes: e - s,
    });
  };
  return (
    <div className="flex flex-col gap-1.5 px-3 py-2">
      <input
        type="text"
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={t('dayCell.eventNamePlaceholder')}
        onCompositionStart={ime.onCompositionStart}
        onCompositionEnd={ime.onCompositionEnd}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !ime.isComposing(e)) {
            e.preventDefault();
            submit();
          }
        }}
        className="h-7 rounded-sm border border-hairline/60 bg-surface-0 px-2 text-xs text-ink-primary outline-none placeholder:text-ink-tertiary focus:border-ink-secondary"
      />
      <div className="flex items-center gap-1.5">
        <input
          type="time"
          value={start}
          onChange={(e) => setStart(e.target.value)}
          className="h-7 flex-1 rounded-sm border border-hairline/60 bg-surface-0 px-1.5 font-mono text-xs tabular-nums text-ink-primary outline-none focus:border-ink-secondary"
        />
        <span className="font-mono text-2xs text-ink-tertiary">→</span>
        <input
          type="time"
          value={end}
          onChange={(e) => setEnd(e.target.value)}
          className="h-7 flex-1 rounded-sm border border-hairline/60 bg-surface-0 px-1.5 font-mono text-xs tabular-nums text-ink-primary outline-none focus:border-ink-secondary"
        />
      </div>
      <div className="flex items-center justify-end gap-1.5 pt-0.5">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-sm px-2 py-0.5 text-2xs text-ink-tertiary transition hover:bg-surface-2 hover:text-ink-primary"
        >
          {t('dayCell.cancel')}
        </button>
        <button
          type="button"
          onClick={submit}
          className="rounded-sm bg-ink-primary px-2 py-0.5 text-2xs text-surface-0 transition hover:bg-ink-primary/90"
        >
          {t('dayCell.save')}
        </button>
      </div>
    </div>
  );
}

function parseHHMM(value: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

/** Read-only context row shown at the very top of the day popover.
 *  Lists every non-editable ExternalEvent on the day (holidays,
 *  observances, makeup-workdays) — user notes are excluded because
 *  the popover already has a dedicated editable "备注" section for
 *  them. Returns null when there's nothing to show, keeping the
 *  popover clean for empty days. */
function NonEditableContextRow({ events }: { events: ExternalEvent[] }) {
  const contextual = events.filter(
    (e) => e.kind === 'holiday' || e.kind === 'observance' || e.kind === 'makeup-workday',
  );
  if (contextual.length === 0) return null;
  return (
    <>
      <div className="flex flex-wrap items-center gap-1 px-3 pb-1 pt-1.5">
        {contextual.map((ev, i) => (
          <ExternalEventChip
            key={`${ev.sourceId}-${i}`}
            event={ev}
            shape="badge"
            className="max-w-full truncate"
          />
        ))}
      </div>
      <div className="mx-3 my-1 h-px bg-surface-3" />
    </>
  );
}

const NOTE_COLOR_CHOICES: ReadonlyArray<RailColor> = [
  'sand',
  'sage',
  'slate',
  'brown',
  'amber',
  'teal',
  'pink',
  'grass',
  'indigo',
  'plum',
];

/** Inline editor for user-defined day notes (ERD §14.3). Form contract:
 *   - `label` required (trimmed); empty submission is a no-op.
 *   - `color` optional (one of Radix-10 RailColor; undefined = default neutral).
 *   - `onDelete` shown only when editing an existing note.
 *  Save / cancel / delete close the editor; the caller handles the
 *  underlying state mutation. */
function UserDayNoteForm({
  initialLabel = '',
  initialColor,
  onSubmit,
  onCancel,
  onDelete,
}: {
  initialLabel?: string;
  initialColor?: RailColor;
  onSubmit: (opts: { label: string; color?: RailColor }) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const { t } = useTranslation('calendar');
  const [label, setLabel] = useState(initialLabel);
  const [color, setColor] = useState<RailColor | undefined>(initialColor);
  const ime = useIme();
  const submit = () => {
    const trimmed = label.trim();
    if (!trimmed) return;
    onSubmit({
      label: trimmed,
      ...(color !== undefined && { color }),
    });
  };
  return (
    <div className="flex flex-col gap-1.5 px-3 py-2">
      <input
        type="text"
        autoFocus
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        placeholder={t('dayCell.notePlaceholder')}
        onCompositionStart={ime.onCompositionStart}
        onCompositionEnd={ime.onCompositionEnd}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !ime.isComposing(e)) {
            e.preventDefault();
            submit();
          }
          if (e.key === 'Escape' && !ime.isComposing(e)) {
            // Composing Esc = cancel the IME candidate, not the form.
            e.preventDefault();
            onCancel();
          }
        }}
        className="h-7 rounded-sm border border-hairline/60 bg-surface-0 px-2 text-xs text-ink-primary outline-none placeholder:text-ink-tertiary focus:border-ink-secondary"
      />
      {/* Selected swatch is differentiated three ways: 2px ring +
          inset Check icon + slight scale-up. 1px border alone (the
          previous design) was too subtle to read against muted
          background tones. */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setColor(undefined)}
          aria-label="No color"
          className={clsx(
            'relative inline-flex h-5 w-5 items-center justify-center rounded-full border transition',
            color === undefined
              ? 'scale-110 border-ink-primary ring-2 ring-ink-primary ring-offset-1 ring-offset-surface-0'
              : 'border-hairline hover:border-ink-tertiary',
          )}
          style={{ background: 'rgb(var(--surface-2))' }}
        >
          {color === undefined && (
            <Check className="h-3 w-3 text-ink-primary" strokeWidth={2.5} />
          )}
        </button>
        {NOTE_COLOR_CHOICES.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setColor(c)}
            aria-label={c}
            className={clsx(
              'relative inline-flex h-5 w-5 items-center justify-center rounded-full border transition',
              color === c
                ? 'scale-110 border-ink-primary ring-2 ring-ink-primary ring-offset-1 ring-offset-surface-0'
                : 'border-hairline hover:border-ink-tertiary',
            )}
            style={{ background: RAIL_COLOR_HEX[c] }}
          >
            {color === c && (
              <Check className="h-3 w-3 text-white" strokeWidth={2.5} />
            )}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between gap-1.5 pt-0.5">
        {onDelete ? (
          <button
            type="button"
            onClick={onDelete}
            className="rounded-sm px-2 py-0.5 text-2xs text-ink-tertiary transition hover:bg-surface-2 hover:text-cta"
          >
            {t('dayCell.delete')}
          </button>
        ) : (
          <span aria-hidden />
        )}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-sm px-2 py-0.5 text-2xs text-ink-tertiary transition hover:bg-surface-2 hover:text-ink-primary"
          >
            {t('dayCell.cancel')}
          </button>
          <button
            type="button"
            onClick={submit}
            className="rounded-sm bg-ink-primary px-2 py-0.5 text-2xs text-surface-0 transition hover:bg-ink-primary/90"
          >
            {t('dayCell.save')}
          </button>
        </div>
      </div>
    </div>
  );
}
