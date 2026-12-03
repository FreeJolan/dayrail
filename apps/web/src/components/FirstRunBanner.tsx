import { useState } from 'react';
import { X, Info } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';

// ERD §5.4 E1: the dismissible inline banner shown the first time a user
// enters the Template Editor, explaining the no-save model.

export function FirstRunBanner() {
  const { t } = useTranslation('shell');
  const [visible, setVisible] = useState(true);
  if (!visible) return null;
  return (
    <aside
      role="note"
      className="flex items-start gap-3 rounded-md bg-surface-1 px-4 py-3 text-sm text-ink-secondary"
    >
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-ink-tertiary" strokeWidth={1.6} />
      <div className="flex-1">
        <Trans
          t={t}
          i18nKey="firstRun.body"
          components={{
            lead: <span className="text-ink-primary" />,
            chip: (
              <span className="inline-flex items-center gap-1 rounded-sm bg-surface-2 px-1.5 py-0.5 text-xs font-medium text-ink-primary" />
            ),
          }}
        />
      </div>
      <button
        type="button"
        onClick={() => setVisible(false)}
        aria-label={t('firstRun.dismiss')}
        className="rounded-sm p-1 text-ink-tertiary transition hover:bg-surface-2 hover:text-ink-secondary"
      >
        <X className="h-3.5 w-3.5" strokeWidth={1.8} />
      </button>
    </aside>
  );
}
