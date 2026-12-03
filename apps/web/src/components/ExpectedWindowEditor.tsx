import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Check, ChevronDown, X } from 'lucide-react';
import {
  normalizeExpectedWindow,
  type ExpectedWindow,
} from '@dayrail/core';
import { clsx } from 'clsx';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from './primitives/Popover';
import { useTranslation } from 'react-i18next';
import { formatExpectedWindow } from '@/i18n/expectedWindow';
import { useIntlLocale } from '@/i18n';

interface Props {
  value?: ExpectedWindow;
  inherited?: ExpectedWindow;
  inheritedLabel?: string;
  onChange: (value: ExpectedWindow | undefined) => void;
  className?: string;
}

export function ExpectedWindowEditor({
  value,
  inherited,
  inheritedLabel,
  onChange,
  className,
}: Props) {
  const { t } = useTranslation('tasks');
  const locale = useIntlLocale();
  const [open, setOpen] = useState(false);
  const effective = value ?? inherited;
  const label = effective
    ? formatExpectedWindow(effective, locale)
    : t('expectedWindow.set');
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={clsx(
            'inline-flex min-w-0 items-center gap-2 rounded-md bg-surface-1 px-2.5 py-1.5 text-left text-xs transition hover:bg-surface-2',
            className,
          )}
        >
          <CalendarClock className="h-3.5 w-3.5 shrink-0 text-ink-tertiary" strokeWidth={1.7} />
          <span className={clsx('truncate', effective ? 'text-ink-primary' : 'text-ink-tertiary')}>
            {label}
          </span>
          {!value && inherited && (
            <span className="shrink-0 font-mono text-[9px] uppercase tracking-widest text-ink-tertiary">
              {t('expectedWindow.inheritedFrom', { source: inheritedLabel ?? 'Project' })}
            </span>
          )}
          <ChevronDown className="ml-auto h-3 w-3 shrink-0 text-ink-tertiary" strokeWidth={1.8} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={5} className="w-[292px] p-3">
        <ExpectedWindowForm
          value={value}
          inherited={inherited}
          onSubmit={(next) => {
            onChange(next);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

function ExpectedWindowForm({
  value,
  inherited,
  onSubmit,
}: {
  value?: ExpectedWindow;
  inherited?: ExpectedWindow;
  onSubmit: (value: ExpectedWindow | undefined) => void;
}) {
  const { t } = useTranslation('tasks');
  const initial = useMemo(() => value ?? inherited ?? weekWindow(new Date()), [value, inherited]);
  const [draft, setDraft] = useState(initial);
  useEffect(() => setDraft(initial), [initial]);
  const normalized = normalizeExpectedWindow(draft);
  const presets = [
    { key: 'today', label: t('expectedWindow.today'), value: dayWindow(new Date()) },
    { key: 'thisWeek', label: t('expectedWindow.thisWeek'), value: weekWindow(new Date()) },
    { key: 'nextWeek', label: t('expectedWindow.nextWeek'), value: weekWindow(addDays(new Date(), 7)) },
    { key: 'thisMonth', label: t('expectedWindow.thisMonth'), value: monthWindow(new Date()) },
    { key: 'nextMonth', label: t('expectedWindow.nextMonth'), value: monthWindow(addMonths(new Date(), 1)) },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div>
        <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
          {t('expectedWindow.title')}
        </span>
        <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
          {t('expectedWindow.hint')}
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {presets.map((preset) => {
          const active =
            preset.value.startDate === draft.startDate &&
            preset.value.endDate === draft.endDate;
          return (
            <button
              key={preset.key}
              type="button"
              onClick={() => setDraft(preset.value)}
              className={clsx(
                'rounded-sm px-2 py-1 text-xs transition',
                active
                  ? 'bg-ink-primary text-surface-0'
                  : 'bg-surface-2 text-ink-secondary hover:text-ink-primary',
              )}
            >
              {preset.label}
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <input
          type="date"
          value={draft.startDate}
          onChange={(event) =>
            setDraft({
              startDate: event.target.value,
              endDate: draft.endDate,
              precision: event.target.value === draft.endDate ? 'day' : 'range',
            })
          }
          className="h-8 min-w-0 rounded-md border border-hairline/60 bg-surface-0 px-2 font-mono text-xs text-ink-primary outline-none focus:border-ink-secondary"
        />
        <span className="text-ink-tertiary">→</span>
        <input
          type="date"
          value={draft.endDate}
          onChange={(event) =>
            setDraft({
              startDate: draft.startDate,
              endDate: event.target.value,
              precision: draft.startDate === event.target.value ? 'day' : 'range',
            })
          }
          className="h-8 min-w-0 rounded-md border border-hairline/60 bg-surface-0 px-2 font-mono text-xs text-ink-primary outline-none focus:border-ink-secondary"
        />
      </div>
      {!normalized && (
        <p className="text-xs text-red-500">{t('expectedWindow.invalid')}</p>
      )}
      <div className="flex items-center justify-between pt-1">
        {value && (
          <button
            type="button"
            onClick={() => onSubmit(undefined)}
            className="inline-flex items-center gap-1 rounded-sm px-2 py-1 text-xs text-ink-tertiary transition hover:bg-surface-2 hover:text-red-500"
          >
            <X className="h-3 w-3" strokeWidth={1.8} />
            {inherited ? t('expectedWindow.clearToInherit') : t('expectedWindow.clear')}
          </button>
        )}
        <button
          type="button"
          disabled={!normalized}
          onClick={() => normalized && onSubmit(normalized)}
          className="ml-auto inline-flex items-center gap-1 rounded-md bg-ink-primary px-2.5 py-1.5 text-xs text-surface-0 transition hover:opacity-90 disabled:opacity-40"
        >
          <Check className="h-3 w-3" strokeWidth={2} />
          {t('expectedWindow.save')}
        </button>
      </div>
    </div>
  );
}

function dateOnly(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(date: Date, amount: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

function addMonths(date: Date, amount: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth() + amount, 1);
  return next;
}

function dayWindow(date: Date): ExpectedWindow {
  const value = dateOnly(date);
  return { startDate: value, endDate: value, precision: 'day' };
}

function weekWindow(date: Date): ExpectedWindow {
  const monday = new Date(date);
  const day = monday.getDay();
  monday.setDate(monday.getDate() - (day === 0 ? 6 : day - 1));
  return {
    startDate: dateOnly(monday),
    endDate: dateOnly(addDays(monday, 6)),
    precision: 'week',
  };
}

function monthWindow(date: Date): ExpectedWindow {
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  return {
    startDate: dateOnly(first),
    endDate: dateOnly(last),
    precision: 'month',
  };
}
