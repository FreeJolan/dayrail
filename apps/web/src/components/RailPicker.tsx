import { useMemo, useState } from 'react';
import { clsx } from 'clsx';
import { Check, ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  toIsoDate,
  useStore,
  type HabitBinding,
  type Rail,
  type Task,
  type Template,
} from '@dayrail/core';
import { RAIL_COLOR_HEX } from './railColors';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from './primitives/Popover';

// Shared rail-picker that surfaces *current usage* alongside each
// option. The goal is to make "this rail is already carrying things"
// visible at pick time — so the user doesn't accidentally pile a
// second habit or task onto a rail that's already packed.
//
// Usage chip format (per rail):
//   • "绑定 ×N" — active HabitBinding count for this rail
//   • "今日 ×M" — pending/in-progress tasks scheduled on this rail
//                  for today (date-scoped; v0.5 may broaden to cycle)
//   • 空 rail 不显示 chip
//
// Used by SchedulePopover (task → rail) and HabitDetail (habit → rail
// via HabitBinding).

interface Props {
  /** Candidate rails, already filtered by caller (e.g. templateKey). */
  rails: Rail[];
  /** All templates — used for group labels. */
  templates: Record<string, Template>;
  /** Current selection (railId). Empty string = none. */
  value: string;
  onChange: (railId: string) => void;
  /** Optional: highlight the group matching the date-resolved template.
   *  SchedulePopover passes the pickTemplateForDate result here. */
  activeTemplateKey?: string;
  /** Optional: ISO date used to scope the "今日 ×M" count. Defaults
   *  to today (local). */
  usageDate?: string;
  placeholder?: string;
  /** Optional className for the trigger button so callers can size it. */
  className?: string;
  /** Flat mode (ERD §6.7.9 — template is chosen by an external control
   *  upstream, so the rail list must NOT re-introduce template grouping).
   *  When true, `rails` is assumed already scoped to one template and is
   *  rendered as a single flat list with no group headers / no
   *  "其它模板" toggle. */
  flat?: boolean;
}

export function RailPicker({
  rails,
  templates,
  value,
  onChange,
  activeTemplateKey,
  usageDate,
  placeholder,
  className,
  flat = false,
}: Props) {
  const { t } = useTranslation('templates');
  const [open, setOpen] = useState(false);

  // Subscribe to raw maps only, derive usage via useMemo — see the
  // "Zustand selectors" memory.
  const tasksMap = useStore((s) => s.tasks);
  const habitBindingsMap = useStore((s) => s.habitBindings);

  const usageByRail = useMemo(
    () =>
      computeUsage(tasksMap, habitBindingsMap, usageDate ?? toIsoDate(new Date())),
    [tasksMap, habitBindingsMap, usageDate],
  );

  const groups = useMemo(() => groupRails(rails), [rails]);
  // ERD §5.5.2 — split into "active template" group (always
  // expanded at top) and "other templates" groups (collapsed
  // behind a single "其它模板的 Rail" toggle). When there's no
  // activeTemplateKey the picker has no concept of "the day's
  // template" so everything renders expanded, no fallback toggle.
  const activeGroup = useMemo(
    () =>
      activeTemplateKey && groups.has(activeTemplateKey)
        ? { templateKey: activeTemplateKey, list: groups.get(activeTemplateKey)! }
        : null,
    [groups, activeTemplateKey],
  );
  const otherGroups = useMemo(
    () =>
      [...groups.entries()]
        .filter(([k]) => k !== activeTemplateKey)
        .sort(([a], [b]) => a.localeCompare(b)),
    [groups, activeTemplateKey],
  );
  const otherCount = useMemo(
    () => otherGroups.reduce((acc, [, list]) => acc + list.length, 0),
    [otherGroups],
  );
  // Auto-expand fallback when there's no active group (so the picker
  // is never empty just because the day has no template).
  const [othersExpanded, setOthersExpanded] = useState(false);
  const effectiveOthersExpanded = activeGroup === null ? true : othersExpanded;

  const selected = rails.find((r) => r.id === value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={clsx(
            'inline-flex items-center gap-2 rounded-md border border-hairline/60 bg-surface-0 px-2 py-1.5 text-left text-sm transition hover:border-hairline',
            className,
          )}
        >
          {selected ? (
            <>
              <span
                aria-hidden
                className="h-3 w-[3px] shrink-0 rounded-sm"
                style={{ background: RAIL_COLOR_HEX[selected.color as keyof typeof RAIL_COLOR_HEX] ?? RAIL_COLOR_HEX.slate }}
              />
              <span className="truncate text-ink-primary">{selected.name}</span>
              <span className="font-mono text-2xs tabular-nums text-ink-tertiary">
                {formatRailTime(selected)}
              </span>
            </>
          ) : (
            <span className="text-ink-tertiary">
              {placeholder ?? t('railPicker.placeholder')}
            </span>
          )}
          <ChevronDown
            aria-hidden
            className="ml-auto h-3.5 w-3.5 shrink-0 text-ink-tertiary"
            strokeWidth={1.6}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        collisionPadding={8}
        className="max-h-[min(360px,var(--radix-popover-content-available-height))] w-[340px] max-w-[calc(100vw-16px)] overflow-y-auto p-1"
      >
        {rails.length === 0 && (
          <p className="px-3 py-2 text-xs text-ink-tertiary">
            {t('railPicker.empty')}
          </p>
        )}
        {flat && rails.length > 0 && (
          <RailGroup
            templateKey=""
            list={[...rails].sort((a, b) => a.startMinutes - b.startMinutes)}
            templates={templates}
            value={value}
            isActive={false}
            hideHeader
            usageByRail={usageByRail}
            onPick={(id) => {
              onChange(id);
              setOpen(false);
            }}
          />
        )}
        {!flat && activeGroup && (
          <RailGroup
            templateKey={activeGroup.templateKey}
            list={activeGroup.list}
            templates={templates}
            value={value}
            isActive
            usageByRail={usageByRail}
            onPick={(id) => {
              onChange(id);
              setOpen(false);
            }}
          />
        )}
        {!flat && activeGroup === null && otherGroups.length > 0 && (
          // No template resolved for the picked date — hint at top so
          // the user understands why no "active" group is shown.
          <p className="px-3 pb-1 pt-2 text-xs text-ink-tertiary">
            {t('railPicker.noTemplateHint')}
          </p>
        )}
        {!flat && otherGroups.length > 0 && activeGroup !== null && (
          <button
            type="button"
            onClick={() => setOthersExpanded((v) => !v)}
            className="mt-1 flex w-full items-center gap-1.5 rounded-md px-3 py-1.5 text-left text-2xs uppercase tracking-widest text-ink-tertiary/80 transition hover:bg-surface-2 hover:text-ink-secondary"
          >
            <ChevronDown
              aria-hidden
              className={clsx(
                'h-3 w-3 shrink-0 transition-transform',
                effectiveOthersExpanded ? 'rotate-0' : '-rotate-90',
              )}
              strokeWidth={1.8}
            />
            <span className="font-mono">
              {t('railPicker.otherTemplates', { count: otherCount })}
            </span>
          </button>
        )}
        {!flat &&
          effectiveOthersExpanded &&
          otherGroups.map(([templateKey, list]) => (
            <RailGroup
              key={templateKey}
              templateKey={templateKey}
              list={list}
              templates={templates}
              value={value}
              isActive={false}
              usageByRail={usageByRail}
              onPick={(id) => {
                onChange(id);
                setOpen(false);
              }}
            />
          ))}
      </PopoverContent>
    </Popover>
  );
}

function RailGroup({
  templateKey,
  list,
  templates,
  value,
  isActive,
  hideHeader = false,
  usageByRail,
  onPick,
}: {
  templateKey: string;
  list: Rail[];
  templates: Record<string, Template>;
  value: string;
  isActive: boolean;
  hideHeader?: boolean;
  usageByRail: Map<string, RailUsage>;
  onPick: (railId: string) => void;
}) {
  const { t } = useTranslation('templates');
  const tpl = templates[templateKey];
  return (
    <div className="flex flex-col">
      {!hideHeader && (
        <div className="flex items-center gap-1.5 px-3 pb-0.5 pt-2">
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary/80">
            {tpl?.name ?? templateKey}
          </span>
          {isActive && (
            <span className="font-mono text-2xs uppercase tracking-widest text-ink-primary">
              {t('railPicker.activeTemplate')}
            </span>
          )}
        </div>
      )}
      {list.map((r) => {
        const active = r.id === value;
        const usage = usageByRail.get(r.id);
        return (
          <button
            key={r.id}
            type="button"
            onClick={() => onPick(r.id)}
            className={clsx(
              'flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm transition',
              active ? 'bg-surface-2' : 'hover:bg-surface-2',
            )}
          >
            <span
              aria-hidden
              className="h-3 w-[3px] shrink-0 rounded-sm"
              style={{
                background:
                  RAIL_COLOR_HEX[r.color as keyof typeof RAIL_COLOR_HEX] ??
                  RAIL_COLOR_HEX.slate,
              }}
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-ink-primary">{r.name}</span>
              <span className="font-mono text-2xs tabular-nums text-ink-tertiary">
                {formatRailTime(r)}
              </span>
            </span>
            {usage && <UsageChips usage={usage} />}
            {active && (
              <Check
                className="h-3.5 w-3.5 shrink-0 text-ink-tertiary"
                strokeWidth={2}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

interface RailUsage {
  bindings: number;
  tasksToday: number;
}

function UsageChips({ usage }: { usage: RailUsage }) {
  const { t } = useTranslation('templates');
  return (
    <span className="flex items-center gap-1">
      {usage.bindings > 0 && (
        <span
          title={t('railPicker.bindingsTitle', { count: usage.bindings })}
          className="rounded-sm bg-surface-2 px-1 py-0.5 font-mono text-[10px] tabular-nums text-ink-tertiary"
        >
          {t('railPicker.bindingsChip', { count: usage.bindings })}
        </span>
      )}
      {usage.tasksToday > 0 && (
        <span
          title={t('railPicker.tasksTitle', { count: usage.tasksToday })}
          className="rounded-sm bg-surface-2 px-1 py-0.5 font-mono text-[10px] tabular-nums text-ink-tertiary"
        >
          {t('railPicker.tasksChip', { count: usage.tasksToday })}
        </span>
      )}
    </span>
  );
}

function computeUsage(
  tasksMap: Record<string, Task>,
  habitBindingsMap: Record<string, HabitBinding>,
  date: string,
): Map<string, RailUsage> {
  const out = new Map<string, RailUsage>();
  const bump = (railId: string, field: keyof RailUsage) => {
    const cur = out.get(railId) ?? { bindings: 0, tasksToday: 0 };
    cur[field]++;
    out.set(railId, cur);
  };
  for (const b of Object.values(habitBindingsMap)) bump(b.railId, 'bindings');
  for (const t of Object.values(tasksMap)) {
    if (!t.slot) continue;
    if (t.slot.date !== date) continue;
    if (t.status !== 'pending' && t.status !== 'in-progress') continue;
    bump(t.slot.railId, 'tasksToday');
  }
  return out;
}

function groupRails(rails: Rail[]): Map<string, Rail[]> {
  const sorted = [...rails].sort((a, b) => a.startMinutes - b.startMinutes);
  const groups = new Map<string, Rail[]>();
  for (const r of sorted) {
    const list = groups.get(r.templateKey) ?? [];
    list.push(r);
    groups.set(r.templateKey, list);
  }
  return groups;
}

function formatRailTime(rail: Rail): string {
  const start = minutesToHHMM(rail.startMinutes);
  const end = minutesToHHMM(rail.startMinutes + rail.durationMinutes);
  return `${start}–${end}`;
}

function minutesToHHMM(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
