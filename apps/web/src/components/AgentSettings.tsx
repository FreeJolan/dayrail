import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Row, Toggle } from './SettingsPrimitives';
import { isTauriRuntime } from '@/lib/versionUpdateContext';
import { setAgentEnabled, useAgentBridge } from '@/lib/agentBridge';
import { resourceDir, join } from '@tauri-apps/api/path';

export function AgentSettings() {
  const { t } = useTranslation('settings');
  const { enabled, running, error } = useAgentBridge();
  const [command, setCommand] = useState('');
  if (!isTauriRuntime()) return null;
  return (
    <section className="mb-8 rounded-lg border border-border-subtle p-5">
      <h2 className="mb-3 text-sm font-medium text-ink-primary">
        {t('agent.title')}
      </h2>
      <Row
        label={t('agent.allow.label')}
        description={t('agent.allow.description')}
        control={
          <Toggle
            checked={enabled}
            onChange={(value) => {
              void setAgentEnabled(value);
            }}
          />
        }
      />
      <p className="mt-2 text-xs text-ink-tertiary">
        {running
          ? t('agent.status.running')
          : enabled
            ? t('agent.status.notConnected')
            : t('agent.status.off')}
      </p>
      {error && (
        <details className="mt-2 text-xs text-warn">
          <summary>{t('agent.details')}</summary>
          {error}
        </details>
      )}
      <button
        className="mt-4 text-xs text-ink-secondary underline"
        onClick={async () => {
          const cli = await join(await resourceDir(), 'cli', 'dayrail.mjs');
          setCommand(`node '${cli.replaceAll("'", "'\\''")}' install`);
        }}
      >
        {t('agent.showCliCommand')}
      </button>
      {command && (
        <p className="mt-3 break-all rounded bg-surface-1 p-3 font-mono text-xs text-ink-secondary">
          {command}
        </p>
      )}
    </section>
  );
}
