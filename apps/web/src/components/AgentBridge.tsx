import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useTranslation } from 'react-i18next';
import type { AgentDeleteConfirmation } from '@dayrail/core';
import {
  reconcileAgentBridge,
  setAgentConfirmation,
  useAgentBridge,
} from '@/lib/agentBridge';
import { isTauriRuntime } from '@/lib/versionUpdateContext';

/** Mounted after BootGate so CLI cannot bypass initial data reconciliation. */
export function AgentBridge() {
  const { t } = useTranslation('settings');
  const [candidate, setCandidate] = useState<AgentDeleteConfirmation | null>(
    null,
  );
  const resolver = useRef<((confirmed: boolean) => void) | null>(null);
  const enabled = useAgentBridge((s) => s.enabled);
  useEffect(() => {
    if (candidate === null) return;
    const timer = setTimeout(() => settle(false), 100_000);
    return () => clearTimeout(timer);
  }, [candidate]);
  const settle = (answer: boolean) => {
    resolver.current?.(answer);
    resolver.current = null;
    setCandidate(null);
  };
  useEffect(() => {
    if (!isTauriRuntime()) return;
    setAgentConfirmation(
      (request) =>
        new Promise((resolve) => {
          resolver.current = resolve;
          setCandidate(request);
        }),
    );
    void reconcileAgentBridge();
    return () => {
      setAgentConfirmation(undefined);
      resolver.current?.(false);
      resolver.current = null;
    };
  }, []);
  useEffect(() => {
    if (!enabled) settle(false);
  }, [enabled]);
  // Core sends a stable code (+ the object's own name); the copy is
  // resolved here so it follows the current UI language.
  const description = (() => {
    if (!candidate) return '';
    const reason = t(`agent.confirm.reason.${candidate.kind}`);
    if (candidate.name !== undefined)
      return t('agent.confirm.request', { name: candidate.name, reason });
    if (candidate.kind === 'habitBinding')
      return t('agent.confirm.requestHabitBinding', { reason });
    if (candidate.kind === 'taskSplit')
      return t('agent.confirm.requestTaskSplit', { reason });
    return t('agent.confirm.requestUnnamed', { reason });
  })();
  return (
    <Dialog.Root
      open={candidate !== null}
      onOpenChange={(open) => {
        if (!open) settle(false);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/25" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[101] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border-subtle bg-surface-0 p-6 shadow-xl">
          <Dialog.Title className="text-base font-medium text-ink-primary">
            {t('agent.confirm.title')}
          </Dialog.Title>
          <Dialog.Description className="mt-3 break-words text-sm text-ink-secondary">
            {description}
          </Dialog.Description>
          <div className="mt-6 flex justify-end gap-3">
            <button
              className="rounded-md bg-surface-2 px-4 py-2 text-sm text-ink-primary"
              onClick={() => settle(false)}
            >
              {t('agent.confirm.cancel')}
            </button>
            <button
              className="rounded-md bg-warn px-4 py-2 text-sm text-surface-0"
              onClick={() => settle(true)}
            >
              {t('agent.confirm.confirm')}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
