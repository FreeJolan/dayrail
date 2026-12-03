import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { selectReflection, useStore } from '@dayrail/core';
import { useIntlLocale } from '@/i18n';
import { formatIsoDate } from '@/i18n/format';
import { MarkdownField } from '@/components/MarkdownField';
import { DayReflectionAi } from '@/components/DayReflectionAi';

// ERD §4.1 / §10.4 — DailyReflection card. Shared between
//   • Today Track (mounted at the bottom, hard-wired to today)
//   • Review · Day scope (anchor follows the URL)
// Both surfaces read the same `state.reflections[date]` row, so writes
// from either side are reflected live in the other.

export interface ReflectionCardProps {
  date: string; // YYYY-MM-DD
  /** Card title — surfaces add their own date subtitle below. */
  title?: string;
  /** Subtitle override; defaults to the formatted `date`. */
  subtitle?: string;
}

export function ReflectionCard({
  date,
  title: titleProp,
  subtitle,
}: ReflectionCardProps) {
  const { t } = useTranslation('review');
  const locale = useIntlLocale();
  const title = titleProp ?? t('reflection.title');
  const reflection = useStore((s) => selectReflection(s, date));
  const setReflection = useStore((s) => s.setReflection);

  const handleCommit = useCallback(
    (next: string | undefined) => {
      void setReflection(date, next ?? '');
    },
    [date, setReflection],
  );

  return (
    <section
      aria-label={`Reflection · ${date}`}
      className="flex flex-col gap-3 rounded-md border border-hairline/60 bg-surface-0 p-5"
    >
      <header className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium text-ink-primary">{title}</h2>
        <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
          {subtitle ?? formatDateLabel(date, locale)}
        </span>
      </header>
      <MarkdownField
        value={reflection?.content}
        onCommit={handleCommit}
        placeholder={t('reflection.placeholder')}
        dialogTitle={`${title} · ${date}`}
        ariaLabel={`Reflection editor for ${date}`}
      />
      {/* ERD §6.6.2 v0.8.2 · Day-scoped AI button. Renders nothing if
          aiEnabled === false OR the reflection is empty (UX gate). */}
      <DayReflectionAi date={date} />
    </section>
  );
}

// Friendly subtitle: `2026-04-27 · Mon` / `2026-04-27 · 周一`. The card
// sits below other timestamped content, so a short Mono label is
// enough; the weekday comes from Intl (ERD §9.7).
function formatDateLabel(iso: string, locale: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  return `${iso} · ${formatIsoDate(iso, { weekday: 'short' }, locale)}`;
}
