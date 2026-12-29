// i18n must initialise before any module renders or throws UI text.
import i18n from './i18n';
import React, { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { StoreError } from '@dayrail/core';
import ReactDOM from 'react-dom/client';
import App from './App';
import { boot } from './boot';
import { startHolidayChecks } from './lib/holidayUpdates';
import { injectThemeTokens } from './lib/themeTokens';
import { initTheme } from './lib/theme';
import { resetLocalData } from './lib/resetLocalData';
import { BootGate } from './lib/sync/BootGate';
import { RuntimeSyncDialog } from './lib/sync/RuntimeSyncDialog';
import './index.css';

// Theme setup runs before React mounts so the loading veil + first
// paint already wear the right mode — no flash of light theme when
// the user has `dark` saved.
injectThemeTokens();
initTheme();

// Boot the data layer before React takes over. v0.7 boot loads a
// single .dryj from OPFS and seeds zustand from the resulting Y.Doc
// — typically <30 ms on a warm cache; first-ever load is the
// migration-script output or the v0.6 sample seed.
const container = document.getElementById('root')!;
const root = ReactDOM.createRoot(container);

root.render(
  <React.StrictMode>
    <LoadingVeil />
  </React.StrictMode>,
);

boot()
  .then(() => {
    startHolidayChecks();
    root.render(
      <React.StrictMode>
        <BootGate>
          <App />
          <RuntimeSyncDialog />
        </BootGate>
      </React.StrictMode>,
    );
  })
  .catch((err) => {
    const error = err as Error;
    // Log the full object so the stack + cause are inspectable in
    // DevTools regardless of what the UI shows.
    console.error('[boot] failed:', error);
    console.error('[boot] stack:', error.stack);
    root.render(
      <React.StrictMode>
        <BootError error={error} />
      </React.StrictMode>,
    );
  });

function LoadingVeil() {
  return (
    <div className="flex h-full items-center justify-center bg-surface-0">
      <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
        Opening DayRail…
      </span>
    </div>
  );
}

function BootError({ error }: { error: Error }) {
  const { t } = useTranslation('common');
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const copy = async () => {
    const text = `${error.name}: ${error.message}\n\n${error.stack ?? ''}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      /* ignore */
    }
  };
  // v0.7: SQLite is gone; the only OPFS file we manage now is
  // dayrail-state.dryj. "Looks corrupt" matches Yjs / .dryj-decode
  // failures so the recovery hint stays accurate.
  const looksCorrupt =
    /\.dryj|DRYJ|invalid update|YjsUnexpectedCase|truncated/i.test(
      `${error.name} ${error.message}`,
    );
  const wipeAndReload = async () => {
    if (
      !window.confirm(
        t('bootError.confirmReset'),
      )
    ) {
      return;
    }
    setResetting(true);
    setResetError(null);
    try {
      await resetLocalData();
    } catch (e) {
      setResetting(false);
      setResetError((e as Error).message);
    }
  };
  return (
    <div className="mx-auto flex min-h-full max-w-2xl flex-col items-start justify-center gap-4 bg-surface-0 px-10 py-16">
      <span className="font-mono text-2xs uppercase tracking-widest text-warn">
        Boot failed
      </span>
      <h1 className="text-xl font-medium text-ink-primary">{t('bootError.title')}</h1>

      <section className="w-full rounded-md bg-surface-1 px-4 py-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
              Error
            </span>
            <p className="break-words text-sm text-ink-primary">
              <span className="font-mono text-ink-secondary">{error.name}: </span>
              {describeBootError(error)}
            </p>
          </div>
          <button
            type="button"
            onClick={copy}
            className="shrink-0 rounded-sm bg-surface-2 px-2.5 py-1 text-xs font-medium text-ink-secondary transition hover:bg-surface-3 hover:text-ink-primary"
          >
            {t('bootError.copy')}
          </button>
        </div>
        {error.stack && (
          <details className="mt-2">
            <summary className="cursor-pointer font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
              Stack
            </summary>
            <pre className="mt-2 overflow-x-auto rounded-sm bg-surface-0 px-3 py-2 font-mono text-2xs leading-relaxed text-ink-secondary">
              {error.stack}
            </pre>
          </details>
        )}
      </section>

      <div className="flex flex-col gap-1 text-xs text-ink-tertiary">
        <p>{t('bootError.causesTitle')}</p>
        <ul className="ml-4 list-disc space-y-0.5">
          <li>{t('bootError.causeInsecure')}</li>
          <li>{t('bootError.causeOldBrowser')}</li>
          <li>{t('bootError.causePrivateWindow')}</li>
          <li>{t('bootError.causeWasm')}</li>
          {looksCorrupt && (
            <li>
              <Trans
                t={t}
                i18nKey="bootError.causeCorrupt"
                components={{ strong: <strong className="text-ink-secondary" /> }}
              />
            </li>
          )}
        </ul>
        <p className="mt-2">
          <Trans
            t={t}
            i18nKey="bootError.stackHint"
            components={{ code: <code className="font-mono" /> }}
          />
        </p>
      </div>

      <section className="flex flex-col gap-2">
        <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
          Recovery
        </span>
        <button
          type="button"
          onClick={wipeAndReload}
          disabled={resetting}
          className="self-start rounded-md bg-warn px-3 py-2 text-sm font-medium text-surface-0 transition hover:brightness-95 disabled:opacity-50"
        >
          {resetting ? t('bootError.resetting') : t('bootError.reset')}
        </button>
        <p className="text-2xs text-ink-tertiary">
          {t('bootError.resetHint')}
        </p>
        {resetError && (
          <p className="rounded-sm bg-surface-1 px-3 py-2 text-xs text-warn">
            {t('bootError.resetFailed', { message: resetError })}
            <br />
            <span className="text-ink-tertiary">{t('bootError.resetFailedHint')}</span>
            <code className="mt-1 block font-mono text-2xs text-ink-secondary">
              {
                "const r = await navigator.storage.getDirectory(); for await (const n of r.keys()) await r.removeEntry(n, {recursive: true}); location.reload();"
              }
            </code>
          </p>
        )}
      </section>
    </div>
  );
}

/** Core errors carry a code and English text for logs; show the
 *  translated message where we know the code. */
function describeBootError(error: Error): string {
  if (error instanceof StoreError && error.code === 'state-file-undecodable') {
    const { reason = '', quarantinedAs } = error.params;
    return quarantinedAs
      ? i18n.t('shell:coreError.stateFileUndecodableQuarantined', { reason, file: quarantinedAs })
      : i18n.t('shell:coreError.stateFileUndecodableNotQuarantined', { reason });
  }
  return error.message;
}
