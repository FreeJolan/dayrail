import { clsx } from 'clsx';
import { Check, Plus, RotateCcw, Sparkles, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import {
  commitDraft,
  IntentParseError,
  parseIntentsFromText,
  storeStagingWriters,
  toggleDraftKind,
  useStagingStore,
  useStore,
  type HabitDraft,
  type HabitSlotDraft,
  type IntentParseErrorCode,
  type OccurrenceScheduleDraft,
  type ParseIntentsConfig,
  type ProposalDraft,
  type ProposalShape,
  type Rail,
  type StagingProposal,
  type TaskDraft,
  type TaskPriority,
  type TaskScheduleDraft,
  type TaskStep,
  type Template,
  type UserProfile,
} from '@dayrail/core';
import { getAiApiKey, subscribeAiApiKey } from '@/lib/aiApiKey';
import i18n, { useIntlLocale } from '@/i18n';
import { formatDate } from '@/i18n/format';
import { lineDisplayName } from '@/i18n/lineName';
import { useIme } from '@/lib/ime';
import { useResolvedTemplateKey } from '@/lib/useResolvedTemplate';
import { MarkdownField } from './MarkdownField';
import { RailPicker } from './RailPicker';
import {
  EffectiveFromPicker,
  resolveEffectiveFromValue,
  type EffectiveFromValue,
} from './EffectiveFromPicker';

// ERD §6.7 — "Proposals": a small global TOOL (not a view). A SideNav
// button / `g a` opens this modal; you paste text → 解析 → review the
// parsed task/habit proposals with native fields → confirm each (creates
// it) or discard. It's a transient working session: re-parsing replaces
// the previous batch, the input text is kept across parses (so you can
// tweak a sentence and re-parse), and closing prompts before discarding
// any not-yet-created proposals. No persistence, no MCP, no inbox.

const AI_BASE_URL_DEFAULT = 'https://openrouter.ai/api/v1';
const COMMIT_TOAST_MS = 8000;

function minutesToHHMM(m: number): string {
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
function hhmmToMinutes(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const mm = Number(m[2]);
  if (h > 23 || mm > 59) return null;
  return h * 60 + mm;
}

type ParseConfigResult =
  | { ok: true; config: ParseIntentsConfig }
  | { ok: false; reason: 'aiDisabled' | 'noApiKey' | 'noModel' };

function buildParseConfig(profile: UserProfile | null, apiKey: string): ParseConfigResult {
  if (profile?.aiEnabled !== true) return { ok: false, reason: 'aiDisabled' };
  const key = apiKey.trim();
  const baseUrl = (profile.aiBaseUrl || AI_BASE_URL_DEFAULT).trim();
  const model = (profile.aiModel ?? '').trim();
  if (!key) return { ok: false, reason: 'noApiKey' };
  if (!model) return { ok: false, reason: 'noModel' };
  return { ok: true, config: { baseUrl, apiKey: key, model } };
}

/** Error shown under the paste box. Our own copy is kept as a key so
 *  it follows a language switch; provider errors carry their message. */
type ParseErrorKey =
  | 'error.empty'
  | 'error.parseFailed'
  | 'error.noStructuredResult'
  | 'error.invalidStructuredResult';
type ParseErrorState = { key: ParseErrorKey } | { message: string };

const PARSE_ERROR_KEYS: Record<IntentParseErrorCode, ParseErrorKey> = {
  'no-structured-result': 'error.noStructuredResult',
  'invalid-structured-result': 'error.invalidStructuredResult',
};

function draftLabel(draft: ProposalDraft): string {
  return draft.kind === 'task' ? draft.title : draft.name;
}

export function StagingModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation('proposals');
  const navigate = useNavigate();
  const proposalsMap = useStagingStore((s) => s.proposals);
  const proposals = useMemo(
    () => Object.values(proposalsMap).sort((a, b) => b.createdAt - a.createdAt),
    [proposalsMap],
  );
  const userProfile = useStore((s) => s.userProfile);
  const [apiKey, setApiKey] = useState(getAiApiKey);
  useEffect(() => subscribeAiApiKey(setApiKey), []);
  const aiConfig = useMemo(() => buildParseConfig(userProfile, apiKey), [userProfile, apiKey]);

  const [pasteText, setPasteText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<(ParseErrorState & { bodyExcerpt?: string }) | null>(null);
  const [lastCommit, setLastCommit] = useState<{ sessionId: string; label: string } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  // Backdrop-dismiss gesture state — see `onBackdropMouseDown`.
  const pressOnBackdropRef = useRef(false);
  const deferCloseRef = useRef(false);

  useEffect(() => {
    if (!lastCommit) return;
    const timer = window.setTimeout(() => setLastCommit(null), COMMIT_TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [lastCommit]);

  // Close = discard not-yet-created proposals (with a confirm) + reset.
  const doClose = () => {
    useStagingStore.getState().clear();
    setPasteText('');
    setError(null);
    setLastCommit(null);
    onClose();
  };
  const requestClose = () => {
    const pending = Object.keys(useStagingStore.getState().proposals).length;
    if (pending > 0 && !window.confirm(i18n.t('proposals:confirmClose', { count: pending }))) {
      return;
    }
    doClose();
  };

  // Gesture-anchored, two-stage backdrop dismiss. Two problems to dodge:
  //   1) A press that STARTS inside the card must never close — even if
  //      the paste box collapses on blur and the card shrinks so the
  //      release lands on the now-exposed backdrop (which would otherwise
  //      resolve the click onto the overlay). So we only dismiss when the
  //      press *began* on the backdrop itself.
  //   2) When a field is focused, the first genuine backdrop click should
  //      only defocus it (it commits on blur); a second click closes.
  // Focus is read at mousedown — by `click` the field has already blurred.
  const onBackdropMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    const onBackdrop = e.target === e.currentTarget;
    pressOnBackdropRef.current = onBackdrop;
    const el = document.activeElement;
    deferCloseRef.current =
      onBackdrop &&
      el instanceof HTMLElement &&
      !!cardRef.current?.contains(el) &&
      (el.tagName === 'INPUT' ||
        el.tagName === 'TEXTAREA' ||
        el.tagName === 'SELECT' ||
        el.isContentEditable);
  };
  const onBackdropClick = () => {
    if (!pressOnBackdropRef.current) return; // gesture began inside the card
    pressOnBackdropRef.current = false;
    if (deferCloseRef.current) {
      deferCloseRef.current = false; // first backdrop click only defocused
      return;
    }
    requestClose();
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // `defaultPrevented` = a nested layer already consumed this Esc
      // (MarkdownField's in-place editor commit-and-exit, Radix's
      // dismissable layers). Without the check, exiting the paste-box
      // editor would also close the whole modal — and with zero
      // proposals that clears the just-committed paste text.
      if (e.key === 'Escape' && !e.defaultPrevented) requestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const handleParse = async () => {
    if (!aiConfig.ok) return;
    const text = pasteText.trim();
    if (!text) return;
    setParsing(true);
    setError(null);
    try {
      // §6.7.8 — ground the model in the user's current setup so it can
      // bind existing rails / place new ones in the right template.
      const s = useStore.getState();
      const context = {
        templates: Object.values(s.templates).map((tpl) => ({ key: tpl.key, name: tpl.name })),
        rails: Object.values(s.rails).map((r) => ({
          id: r.id,
          name: r.name,
          templateKey: r.templateKey,
          startMinutes: r.startMinutes,
          durationMinutes: r.durationMinutes,
        })),
      };
      const drafts = await parseIntentsFromText(text, aiConfig.config, context);
      const store = useStagingStore.getState();
      // Re-parse replaces the previous batch — paste is a scratch you
      // iterate on. The input text is intentionally NOT cleared.
      store.clear();
      for (const draft of drafts) store.addProposal({ draft, source: 'paste' });
      if (drafts.length === 0) {
        setError({ key: 'error.empty' });
      }
    } catch (err) {
      const e = err as { message?: string; bodyExcerpt?: string };
      const base: ParseErrorState =
        err instanceof IntentParseError
          ? { key: PARSE_ERROR_KEYS[err.code] }
          : e.message != null
            ? { message: e.message }
            : { key: 'error.parseFailed' };
      setError({
        ...base,
        ...(e.bodyExcerpt ? { bodyExcerpt: e.bodyExcerpt } : {}),
      });
    } finally {
      setParsing(false);
    }
  };

  const handleCommit = async (proposal: StagingProposal) => {
    // §6.7.8 — allTemplateKeys lets a habit "every day" slot expand to a
    // rail in every template.
    const state = useStore.getState();
    const sessionId = await commitDraft(proposal.draft, storeStagingWriters(state), {
      allTemplateKeys: Object.keys(state.templates),
    });
    useStagingStore.getState().discardProposal(proposal.id);
    setLastCommit({ sessionId, label: draftLabel(proposal.draft) });
  };

  const handleUndoCommit = async () => {
    if (!lastCommit) return;
    await useStore.getState().undoEditSession(lastCommit.sessionId);
    setLastCommit(null);
  };

  return (
    <div
      role="dialog"
      aria-modal
      aria-label="Proposals"
      onMouseDown={onBackdropMouseDown}
      onClick={onBackdropClick}
      className="fixed inset-0 z-[200] flex items-start justify-center overflow-y-auto bg-ink-primary/40 px-6 py-10 backdrop-blur-sm"
    >
      <div
        ref={cardRef}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[80vh] w-full max-w-xl flex-col rounded-md bg-surface-0 shadow-xl"
      >
        <div className="flex items-center gap-2 px-5 py-4">
          <Sparkles className="h-4 w-4 text-ink-secondary" strokeWidth={1.6} aria-hidden />
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-primary">
            Proposals
          </span>
          {proposals.length > 0 && (
            <span className="font-mono text-2xs tabular-nums text-ink-tertiary">
              {proposals.length}
            </span>
          )}
          <button
            type="button"
            onClick={requestClose}
            aria-label={t('close')}
            className="ml-auto inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-tertiary transition hover:bg-surface-2 hover:text-ink-primary"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 pb-5">
          {aiConfig.ok ? (
            <div>
              <MarkdownField
                value={pasteText || undefined}
                onCommit={(v) => setPasteText(v ?? '')}
                placeholder={t('input.placeholder')}
                dialogTitle={t('input.dialogTitle')}
                ariaLabel={t('input.ariaLabel')}
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-2xs text-ink-tertiary">
                  {t('input.hint')}
                </span>
                <button
                  type="button"
                  onClick={handleParse}
                  disabled={parsing || pasteText.trim().length === 0}
                  className="inline-flex items-center gap-1 rounded-md bg-cta px-2.5 py-1 text-xs text-cta-foreground transition enabled:hover:bg-cta-hover disabled:opacity-40"
                >
                  <Sparkles className="h-3 w-3" strokeWidth={1.8} />
                  {parsing ? t('parsing') : t('parse')}
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-md bg-surface-1 px-3 py-2.5 text-xs leading-relaxed text-ink-secondary">
              <Trans
                t={t}
                i18nKey="notConfigured"
                values={{ reason: t(`config.${aiConfig.reason}`) }}
                components={{
                  link: (
                    <button
                      type="button"
                      onClick={() => {
                        navigate('/settings/ai');
                        doClose();
                      }}
                      className="text-ink-primary underline-offset-2 hover:underline"
                    />
                  ),
                }}
              />
            </div>
          )}

          {error && (
            <div className="rounded-md bg-warn-soft px-3 py-2 text-xs text-ink-primary">
              {'key' in error ? t(error.key) : error.message}
              {error.bodyExcerpt && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-2xs text-ink-tertiary">
                    {t('error.details')}
                  </summary>
                  <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-all text-[10px] leading-snug text-ink-tertiary">
                    {error.bodyExcerpt}
                  </pre>
                </details>
              )}
            </div>
          )}

          {lastCommit && (
            <div className="flex items-center justify-between gap-2 rounded-md bg-surface-1 px-3 py-2 text-xs">
              <span className="min-w-0 truncate text-ink-secondary">
                {t('created', { label: lastCommit.label })}
              </span>
              <button
                type="button"
                onClick={handleUndoCommit}
                className="inline-flex shrink-0 items-center gap-1 text-ink-primary transition hover:text-cta"
              >
                <RotateCcw className="h-3 w-3" strokeWidth={1.8} />
                {t('undo')}
              </button>
            </div>
          )}

          {proposals.length === 0 ? (
            <div className="py-8 text-center text-sm leading-relaxed text-ink-tertiary">
              {aiConfig.ok ? t('empty.ready') : t('empty.notConfigured')}
            </div>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {proposals.map((p) => (
                <li key={p.id}>
                  <ProposalCard
                    proposal={p}
                    onCommit={() => handleCommit(p)}
                    onDiscard={() => useStagingStore.getState().discardProposal(p.id)}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

// ── small controls ─────────────────────────────────────────────────

function SegToggle<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ key: T; label: string }>;
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex items-stretch overflow-hidden rounded-sm border border-hairline/60">
      {options.map((o, i) => {
        const active = o.key === value;
        return (
          <button
            key={o.key}
            type="button"
            onClick={() => onChange(o.key)}
            className={clsx(
              'px-2 py-0.5 text-2xs transition',
              i > 0 && 'border-l border-hairline/60',
              active
                ? 'bg-surface-2 text-ink-primary'
                : 'text-ink-tertiary hover:bg-surface-2/70 hover:text-ink-primary',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function WeekdayPicker({
  value,
  onChange,
}: {
  value: number[] | undefined;
  onChange: (next: number[] | undefined) => void;
}) {
  const { t } = useTranslation('proposals');
  const locale = useIntlLocale();
  const set = new Set(value ?? []);
  // Narrow names when they're distinct (zh: 日 一 二…); English narrow
  // names repeat (S M T W T F S), so fall back to short names there.
  const dayDate = (day: number) => new Date(2026, 0, 4 + day); // 2026-01-04 is a Sunday
  const narrow = WEEKDAYS.map((d) => formatDate(dayDate(d), { weekday: 'narrow' }, locale));
  const labels =
    new Set(narrow).size === narrow.length
      ? narrow
      : WEEKDAYS.map((d) => formatDate(dayDate(d), { weekday: 'short' }, locale));
  const toggle = (day: number) => {
    const next = new Set(set);
    if (next.has(day)) next.delete(day);
    else next.add(day);
    const arr = [...next].sort((a, b) => a - b);
    onChange(arr.length > 0 ? arr : undefined);
  };
  return (
    <div className="flex items-center gap-1">
      {WEEKDAYS.map((day) => {
        const active = set.has(day);
        // 2026-01-04 is a Sunday, so day 0..6 maps to Sun..Sat.
        const date = new Date(2026, 0, 4 + day);
        return (
          <button
            key={day}
            type="button"
            onClick={() => toggle(day)}
            title={formatDate(date, { weekday: 'long' }, locale)}
            className={clsx(
              'h-5 min-w-5 rounded-sm px-0.5 text-2xs transition',
              active
                ? 'bg-cta text-cta-foreground'
                : 'bg-surface-1 text-ink-tertiary hover:bg-surface-2 hover:text-ink-primary',
            )}
          >
            {labels[day]}
          </button>
        );
      })}
      {set.size === 0 && <span className="ml-1 text-2xs text-ink-tertiary">{t('weekdays.any')}</span>}
    </div>
  );
}

/** Sunday-first weekday numbers (`Date#getDay`). */
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

const PRIORITIES: TaskPriority[] = ['P0', 'P1', 'P2'];

const SHAPES: ProposalShape[] = ['habit', 'task'];

const fieldCls =
  'rounded-sm border border-hairline/60 bg-surface-1 px-1.5 py-0.5 text-xs text-ink-primary outline-none transition focus:border-ink-secondary';

// ── proposal card (native fields, shape-aware) ─────────────────────

function ProposalCard({
  proposal,
  onCommit,
  onDiscard,
}: {
  proposal: StagingProposal;
  onCommit: () => Promise<void>;
  onDiscard: () => void;
}) {
  const { t } = useTranslation('proposals');
  const draft = proposal.draft;
  const [committing, setCommitting] = useState(false);
  const setDraft = (next: ProposalDraft) =>
    useStagingStore.getState().updateProposal(proposal.id, next);

  if (draft?.kind !== 'task' && draft?.kind !== 'habit') {
    return (
      <div className="flex items-center justify-between gap-2 rounded-md bg-surface-1 p-3 text-xs text-ink-tertiary ring-1 ring-hairline/40">
        <span>{t('card.unrecognized')}</span>
        <button
          type="button"
          onClick={onDiscard}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary"
        >
          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
          {t('card.discard')}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-md bg-surface-1 p-3 ring-1 ring-hairline/40">
      <div className="flex items-center justify-between gap-2">
        <SegToggle
          value={draft.kind}
          options={SHAPES.map((key) => ({ key, label: t(`shape.${key}`) }))}
          onChange={(k) => {
            if (k !== draft.kind) setDraft(toggleDraftKind(draft));
          }}
        />
      </div>

      {draft.kind === 'task' ? (
        <TaskFields draft={draft} setDraft={setDraft} />
      ) : (
        <HabitFields draft={draft} setDraft={setDraft} />
      )}

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onDiscard}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-tertiary transition hover:bg-surface-2 hover:text-ink-primary"
        >
          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
          {t('card.discard')}
        </button>
        <button
          type="button"
          disabled={committing}
          onClick={async () => {
            setCommitting(true);
            try {
              await onCommit();
            } finally {
              setCommitting(false);
            }
          }}
          className="inline-flex items-center gap-1 rounded-md bg-cta px-2.5 py-1 text-xs text-cta-foreground transition enabled:hover:bg-cta-hover disabled:opacity-40"
        >
          <Check className="h-3.5 w-3.5" strokeWidth={2} />
          {committing ? t('card.creating') : t('card.create')}
        </button>
      </div>
    </div>
  );
}

function LabeledText({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit: (next: string) => void;
}) {
  const ime = useIme();
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => {
    const next = text.trim();
    if (next && next !== value) onCommit(next);
    else if (!next) setText(value);
  };
  return (
    <label className="flex flex-col gap-1">
      <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">{label}</span>
      <input
        type="text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onCompositionStart={ime.onCompositionStart}
        onCompositionEnd={ime.onCompositionEnd}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !ime.isComposing(e)) e.currentTarget.blur();
        }}
        className="h-8 w-full rounded-md border border-hairline/60 bg-surface-0 px-2 text-sm font-medium text-ink-primary outline-none transition focus:border-ink-secondary"
      />
    </label>
  );
}

function NoteField({
  value,
  onChange,
}: {
  value: string | undefined;
  onChange: (v: string | undefined) => void;
}) {
  const { t } = useTranslation('proposals');
  return (
    <div className="flex flex-col gap-1">
      <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
        {t('note.label')}
      </span>
      <MarkdownField
        value={value}
        onCommit={onChange}
        placeholder={t('note.placeholder')}
        dialogTitle={t('note.dialogTitle')}
        ariaLabel={t('note.ariaLabel')}
      />
    </div>
  );
}

function TaskFields({ draft, setDraft }: { draft: TaskDraft; setDraft: (d: ProposalDraft) => void }) {
  const { t } = useTranslation('proposals');
  const linesMap = useStore((s) => s.lines);
  const railsMap = useStore((s) => s.rails);
  const templatesMap = useStore((s) => s.templates);
  const rails = useMemo(() => Object.values(railsMap), [railsMap]);
  const hasSteps = draft.steps.length > 0;
  const projectLines = useMemo(
    () =>
      Object.values(linesMap)
        .filter((l) => l.status === 'active' && (l.isDefault || l.kind === 'project'))
        .sort((a, b) => {
          if (a.isDefault && !b.isDefault) return -1;
          if (!a.isDefault && b.isDefault) return 1;
          return a.name.localeCompare(b.name);
        }),
    [linesMap],
  );

  const setStep = (idx: number, step: TaskStep) =>
    setDraft({ ...draft, steps: draft.steps.map((s, i) => (i === idx ? step : s)) });
  const removeStep = (idx: number) =>
    setDraft({ ...draft, steps: draft.steps.filter((_, i) => i !== idx) });

  return (
    <>
      <LabeledText
        label={t('task.title')}
        value={draft.title}
        onCommit={(title) => setDraft({ ...draft, title })}
      />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-2">
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            {t('task.line')}
          </span>
          <select
            value={draft.lineId}
            onChange={(e) => setDraft({ ...draft, lineId: e.target.value })}
            className={fieldCls}
          >
            {projectLines.map((l) => (
              <option key={l.id} value={l.id}>
                {lineDisplayName(l)}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center gap-2">
          <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
            {t('task.priority')}
          </span>
          <SegToggle<TaskPriority | 'none'>
            value={draft.priority ?? 'none'}
            options={[
              { key: 'none', label: t('priority.none') },
              ...PRIORITIES.map((p) => ({ key: p, label: p })),
            ]}
            onChange={(p) => setDraft(p === 'none' ? omitPriority(draft) : { ...draft, priority: p })}
          />
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
          {t('task.steps')}
        </span>
        {draft.steps.length === 0 && (
          <span className="text-2xs text-ink-tertiary">{t('task.noSteps')}</span>
        )}
        {draft.steps.map((step, i) => (
          <div key={i} className="flex flex-col gap-1.5 rounded-sm bg-surface-0 p-2">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={step.label}
                placeholder={t('task.stepPlaceholder')}
                onChange={(e) => setStep(i, { ...step, label: e.target.value })}
                className={clsx(fieldCls, 'flex-1')}
              />
              <span className="flex items-center gap-1">
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={step.percent ?? ''}
                  placeholder={t('task.milestonePlaceholder')}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === '') {
                      setStep(i, { ...step, percent: undefined });
                    } else {
                      const n = Number(v);
                      if (Number.isFinite(n)) {
                        setStep(i, { ...step, percent: Math.max(0, Math.min(100, n)) });
                      }
                    }
                  }}
                  className={clsx(fieldCls, 'w-16 tabular-nums')}
                />
                <span className="text-2xs text-ink-tertiary">%</span>
              </span>
              <button
                type="button"
                onClick={() => removeStep(i)}
                aria-label={t('task.removeStep')}
                className="inline-flex h-5 w-5 items-center justify-center rounded-sm text-ink-tertiary transition hover:bg-surface-2 hover:text-ink-primary"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.7} />
              </button>
            </div>
            <StepScheduleControl
              rails={rails}
              templatesMap={templatesMap}
              value={step.schedule}
              onChange={(sched) =>
                setStep(i, sched ? { ...step, schedule: sched } : stripStepSchedule(step))
              }
            />
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            setDraft({ ...draft, steps: [...draft.steps, { label: t('task.newStep') }] })
          }
          className="inline-flex w-fit items-center gap-1 rounded-sm px-1.5 py-0.5 text-2xs text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary"
        >
          <Plus className="h-3 w-3" strokeWidth={1.8} />
          {t('task.addStep')}
        </button>
      </div>

      {/* §6.7.8 — whole-task scheduling only when there are no 切分; with
          steps, each step schedules itself (above). */}
      {!hasSteps && (
        <TaskScheduleField draft={draft} setDraft={setDraft} rails={rails} templatesMap={templatesMap} />
      )}

      <NoteField value={draft.note} onChange={(v) => setDraft({ ...draft, note: v })} />
    </>
  );
}

function omitPriority(draft: TaskDraft): TaskDraft {
  const { priority: _priority, ...rest } = draft;
  return rest;
}

// ERD §6.7.9 — bind an existing rail via an EXPLICIT two-step choice:
// pick a template first, then a rail within it. Replaces the old single
// grouped RailPicker (where the template was only a dropdown-group
// label). The slot stores just `railId`; the template is derived from
// the chosen rail, and switching template re-seeds the rail to the
// first one in that template.
function ExistingRailSlotPicker({
  rails,
  templatesMap,
  templateList,
  railId,
  onChange,
}: {
  rails: Rail[];
  templatesMap: Record<string, Template>;
  templateList: { key: string; name: string }[];
  railId: string;
  onChange: (railId: string) => void;
}) {
  const { t } = useTranslation('proposals');
  const railTemplate = rails.find((r) => r.id === railId)?.templateKey;
  const [tplKey, setTplKey] = useState<string>(
    railTemplate ?? templateList[0]?.key ?? '',
  );
  // Resync when the selected rail's template changes from outside.
  useEffect(() => {
    if (railTemplate && railTemplate !== tplKey) setTplKey(railTemplate);
  }, [railTemplate]); // eslint-disable-line react-hooks/exhaustive-deps

  const railsInTpl = useMemo(
    () => rails.filter((r) => r.templateKey === tplKey),
    [rails, tplKey],
  );

  return (
    <div className="flex min-w-[220px] flex-1 items-center gap-1.5">
      <select
        value={tplKey}
        onChange={(e) => {
          const next = e.target.value;
          setTplKey(next);
          // Re-seed the rail to the first one in the newly chosen
          // template (or clear if that template has no rails yet).
          onChange(rails.find((r) => r.templateKey === next)?.id ?? '');
        }}
        className={clsx(fieldCls, 'shrink-0')}
        aria-label={t('template')}
      >
        {templateList.map((tpl) => (
          <option key={tpl.key} value={tpl.key}>
            {tpl.name}
          </option>
        ))}
      </select>
      <div className="min-w-0 flex-1">
        <RailPicker
          rails={railsInTpl}
          templates={templatesMap}
          value={railId}
          onChange={onChange}
          flat
          placeholder={t('pickRail')}
          className="w-full"
        />
      </div>
    </div>
  );
}

function HabitFields({ draft, setDraft }: { draft: HabitDraft; setDraft: (d: ProposalDraft) => void }) {
  const { t } = useTranslation('proposals');
  const railsMap = useStore((s) => s.rails);
  const templatesMap = useStore((s) => s.templates);
  const rails = useMemo(() => Object.values(railsMap), [railsMap]);
  const templateList = useMemo(
    () => Object.values(templatesMap).map((tpl) => ({ key: tpl.key, name: tpl.name })),
    [templatesMap],
  );
  const [effValue, setEffValue] = useState<EffectiveFromValue>({ mode: 'today' });

  const setSlots = (slots: HabitSlotDraft[]) => setDraft({ ...draft, slots });
  const patchSlot = (idx: number, slot: HabitSlotDraft) =>
    setSlots(draft.slots.map((s, i) => (i === idx ? slot : s)));
  const removeSlot = (idx: number) => setSlots(draft.slots.filter((_, i) => i !== idx));

  return (
    <>
      <LabeledText
        label={t('habit.name')}
        value={draft.name}
        onCommit={(n) => setDraft({ ...draft, name: n })}
      />

      <div className="flex flex-col gap-2">
        <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
          {t('habit.slots')}
        </span>
        {draft.slots.length === 0 && (
          <span className="text-2xs text-ink-tertiary">{t('habit.noSlots')}</span>
        )}
        {draft.slots.map((slot, i) => (
          <div key={i} className="flex flex-col gap-1.5 rounded-sm bg-surface-0 p-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <SegToggle
                value={slot.mode}
                options={[
                  { key: 'new', label: t('habit.slotNew') },
                  { key: 'existing', label: t('habit.slotExisting') },
                ]}
                onChange={(mode) => {
                  if (mode === slot.mode) return;
                  if (mode === 'existing') {
                    patchSlot(i, {
                      mode: 'existing',
                      railId: rails[0]?.id ?? '',
                      ...(slot.weekdays ? { weekdays: slot.weekdays } : {}),
                    });
                  } else {
                    patchSlot(i, {
                      mode: 'new',
                      startMinutes: 9 * 60,
                      ...(slot.weekdays ? { weekdays: slot.weekdays } : {}),
                    });
                  }
                }}
              />
              {slot.mode === 'new' ? (
                <>
                  <input
                    type="time"
                    value={minutesToHHMM(slot.startMinutes)}
                    onChange={(e) => {
                      const m = hhmmToMinutes(e.target.value);
                      if (m != null) patchSlot(i, { ...slot, startMinutes: m });
                    }}
                    className={clsx(fieldCls, 'tabular-nums')}
                  />
                  <span className="flex items-center gap-1">
                    <input
                      type="number"
                      min={1}
                      value={slot.durationMinutes ?? 30}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v > 0) patchSlot(i, { ...slot, durationMinutes: v });
                      }}
                      className={clsx(fieldCls, 'w-14 tabular-nums')}
                    />
                    <span className="text-2xs text-ink-tertiary">{t('minutes')}</span>
                  </span>
                </>
              ) : (
                <ExistingRailSlotPicker
                  rails={rails}
                  templatesMap={templatesMap}
                  templateList={templateList}
                  railId={slot.railId}
                  onChange={(railId) => patchSlot(i, { ...slot, railId })}
                />
              )}
              <button
                type="button"
                onClick={() => removeSlot(i)}
                aria-label={t('habit.removeSlot')}
                className="ml-auto inline-flex h-5 w-5 items-center justify-center rounded-sm text-ink-tertiary transition hover:bg-surface-2 hover:text-ink-primary"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.7} />
              </button>
            </div>
            {slot.mode === 'new' && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
                  {t('habit.appliesTo')}
                </span>
                <TemplateScopePicker
                  templates={templateList}
                  value={slot.templateKeys}
                  onChange={(keys) =>
                    patchSlot(
                      i,
                      keys && keys.length > 0
                        ? { ...slot, templateKeys: keys }
                        : stripTemplateKeys(slot),
                    )
                  }
                />
              </div>
            )}
            <div className="flex items-center gap-2">
              <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
                {t('habit.weekdays')}
              </span>
              <WeekdayPicker
                value={slot.weekdays}
                onChange={(wd) => patchSlot(i, wd ? { ...slot, weekdays: wd } : stripWeekdays(slot))}
              />
            </div>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setSlots([...draft.slots, { mode: 'new', startMinutes: 9 * 60 }])}
          className="inline-flex w-fit items-center gap-1 rounded-sm px-1.5 py-0.5 text-2xs text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary"
        >
          <Plus className="h-3 w-3" strokeWidth={1.8} />
          {t('habit.addSlot')}
        </button>
      </div>

      <EffectiveFromPicker
        value={effValue}
        onChange={(v) => {
          setEffValue(v);
          const iso = resolveEffectiveFromValue(v);
          setDraft({ ...draft, ...(iso ? { effectiveFrom: iso } : {}) });
        }}
      />

      <NoteField value={draft.note} onChange={(v) => setDraft({ ...draft, note: v })} />
    </>
  );
}

function stripWeekdays(slot: HabitSlotDraft): HabitSlotDraft {
  const { weekdays: _w, ...rest } = slot;
  return rest;
}

function stripTemplateKeys(slot: Extract<HabitSlotDraft, { mode: 'new' }>): HabitSlotDraft {
  const { templateKeys: _t, ...rest } = slot;
  return rest;
}

// Habit new-rail template scope (§6.7.8). No selection = every day (a rail
// in every template); selecting templates narrows it. Shown with native
// template names, so it reads as a day-scope rather than raw keys.
function TemplateScopePicker({
  templates,
  value,
  onChange,
}: {
  templates: { key: string; name: string }[];
  value: string[] | undefined;
  onChange: (keys: string[] | undefined) => void;
}) {
  const { t } = useTranslation('proposals');
  const selected = new Set(value ?? []);
  const everyday = selected.size === 0;
  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange(next.size === 0 ? undefined : [...next]);
  };
  const chip = (active: boolean) =>
    clsx(
      'rounded-sm px-2 py-0.5 text-2xs transition',
      active ? 'bg-cta text-cta-foreground' : 'bg-surface-2 text-ink-secondary hover:text-ink-primary',
    );
  return (
    <div className="flex flex-wrap items-center gap-1">
      <button type="button" onClick={() => onChange(undefined)} className={chip(everyday)}>
        {t('habit.everyDay')}
      </button>
      {templates.map((tpl) => (
        <button
          key={tpl.key}
          type="button"
          onClick={() => toggle(tpl.key)}
          className={chip(selected.has(tpl.key))}
        >
          {tpl.name}
        </button>
      ))}
    </div>
  );
}

function omitSchedule(draft: TaskDraft): TaskDraft {
  const { schedule: _s, ...rest } = draft;
  return rest;
}

function stripStepSchedule(step: TaskStep): TaskStep {
  const { schedule: _s, ...rest } = step;
  return rest;
}

// Whole-task scheduling (§6.7.8) — only rendered when the task has no
// 切分. No new-rail: a one-off task binds an existing Rail or takes a
// free-time block (a specific time + duration).
function TaskScheduleField({
  draft,
  setDraft,
  rails,
  templatesMap,
}: {
  draft: TaskDraft;
  setDraft: (d: ProposalDraft) => void;
  rails: Rail[];
  templatesMap: Record<string, Template>;
}) {
  const { t } = useTranslation('proposals');
  const sched = draft.schedule;
  const mode: 'none' | 'rail' | 'free' = sched?.mode ?? 'none';
  const setSchedule = (schedule: TaskScheduleDraft | undefined) =>
    setDraft(schedule ? { ...draft, schedule } : omitSchedule(draft));

  // ERD §6.7.9 — when a date is set it decides the template; scope the
  // rail list to it. No date → all rails grouped (the picker's default).
  const resolvedTemplateKey = useResolvedTemplateKey(sched?.date);
  const railsInScope = useMemo(
    () =>
      resolvedTemplateKey
        ? rails.filter((r) => r.templateKey === resolvedTemplateKey)
        : rails,
    [rails, resolvedTemplateKey],
  );
  // Drop a picked rail that no longer belongs to the date's template.
  useEffect(() => {
    if (sched?.mode !== 'rail' || !sched.railId || !resolvedTemplateKey) return;
    const r = rails.find((x) => x.id === sched.railId);
    if (r && r.templateKey !== resolvedTemplateKey) {
      setSchedule({ ...sched, railId: '' });
    }
    // Only react to template changes; setSchedule/sched are stable enough
    // for this guard (clearing railId makes the next run a no-op).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedTemplateKey]);

  return (
    <div className="flex flex-col gap-1.5">
      <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
        {t('schedule.optional')}
      </span>
      <SegToggle
        value={mode}
        options={[
          { key: 'none', label: t('schedule.none') },
          { key: 'rail', label: t('schedule.rail') },
          { key: 'free', label: t('schedule.free') },
        ]}
        onChange={(m) => {
          if (m === mode) return;
          if (m === 'none') setSchedule(undefined);
          else if (m === 'rail') setSchedule({ mode: 'rail', railId: rails[0]?.id ?? '' });
          else setSchedule({ mode: 'free', startMinutes: 9 * 60 });
        }}
      />
      {sched?.mode === 'rail' && (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="min-w-[160px] flex-1">
              <RailPicker
                rails={railsInScope}
                templates={templatesMap}
                value={sched.railId}
                onChange={(railId) => setSchedule({ ...sched, railId })}
                flat={!!resolvedTemplateKey}
                placeholder={t('pickOneRail')}
              />
            </div>
            <input
              type="date"
              value={sched.date ?? ''}
              onChange={(e) => setSchedule({ ...sched, date: e.target.value || undefined })}
              className={clsx(fieldCls, 'tabular-nums')}
            />
          </div>
          {resolvedTemplateKey && (
            <span className="text-2xs text-ink-tertiary">
              {t('schedule.templateFromDate', {
                name: templatesMap[resolvedTemplateKey]?.name ?? resolvedTemplateKey,
              })}
            </span>
          )}
        </div>
      )}
      {sched?.mode === 'free' && (
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="time"
            value={minutesToHHMM(sched.startMinutes)}
            onChange={(e) => {
              const m = hhmmToMinutes(e.target.value);
              if (m != null) setSchedule({ ...sched, startMinutes: m });
            }}
            className={clsx(fieldCls, 'tabular-nums')}
          />
          <span className="flex items-center gap-1">
            <input
              type="number"
              min={1}
              value={sched.durationMinutes ?? 30}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) setSchedule({ ...sched, durationMinutes: v });
              }}
              className={clsx(fieldCls, 'w-14 tabular-nums')}
            />
            <span className="text-2xs text-ink-tertiary">{t('minutes')}</span>
          </span>
          <input
            type="date"
            value={sched.date ?? ''}
            onChange={(e) => setSchedule({ ...sched, date: e.target.value || undefined })}
            className={clsx(fieldCls, 'tabular-nums')}
          />
        </div>
      )}
    </div>
  );
}

// Per-occurrence (切分) scheduling — rail only (§10.6 occurrences have no
// free-time slot). Off by default.
function StepScheduleControl({
  rails,
  templatesMap,
  value,
  onChange,
}: {
  rails: Rail[];
  templatesMap: Record<string, Template>;
  value: OccurrenceScheduleDraft | undefined;
  onChange: (v: OccurrenceScheduleDraft | undefined) => void;
}) {
  const { t } = useTranslation('proposals');
  // ERD §6.7.9 — date decides the template; scope rails to it.
  const resolvedTemplateKey = useResolvedTemplateKey(value?.date);
  const railsInScope = useMemo(
    () =>
      resolvedTemplateKey
        ? rails.filter((r) => r.templateKey === resolvedTemplateKey)
        : rails,
    [rails, resolvedTemplateKey],
  );
  useEffect(() => {
    if (!value?.railId || !resolvedTemplateKey) return;
    const r = rails.find((x) => x.id === value.railId);
    if (r && r.templateKey !== resolvedTemplateKey) {
      onChange({ ...value, railId: '' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedTemplateKey]);

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
        {t('schedule.label')}
      </span>
      <SegToggle
        value={value ? 'rail' : 'none'}
        options={[
          { key: 'none', label: t('schedule.noneShort') },
          { key: 'rail', label: t('schedule.rail') },
        ]}
        onChange={(m) => {
          if (m === 'rail' && !value) onChange({ railId: rails[0]?.id ?? '' });
          else if (m === 'none' && value) onChange(undefined);
        }}
      />
      {value && (
        <>
          <div className="min-w-[140px] flex-1">
            <RailPicker
              rails={railsInScope}
              templates={templatesMap}
              value={value.railId}
              onChange={(railId) => onChange({ ...value, railId })}
              flat={!!resolvedTemplateKey}
              placeholder={t('pickOneRail')}
            />
          </div>
          <input
            type="date"
            value={value.date ?? ''}
            onChange={(e) => onChange({ ...value, date: e.target.value || undefined })}
            className={clsx(fieldCls, 'tabular-nums')}
          />
          {resolvedTemplateKey && (
            <span className="w-full text-2xs text-ink-tertiary">
              {t('schedule.templateFromDate', {
                name: templatesMap[resolvedTemplateKey]?.name ?? resolvedTemplateKey,
              })}
            </span>
          )}
        </>
      )}
    </div>
  );
}
