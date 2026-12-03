import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Copy,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  findAffectedFutureAutoTasksForRail,
  purgeFutureAutoTasksForRail,
  useStore,
  type EditSession,
  type Rail,
  type Template as StoreTemplate,
} from '@dayrail/core';
import {
  computeSummary,
  type EditableRail,
  type SampleTemplate,
  type TemplateKey,
} from '@/data/sampleTemplate';
import { FirstRunBanner } from '@/components/FirstRunBanner';
import { EditSessionIndicator } from '@/components/EditSessionIndicator';
import { useIme } from '@/lib/ime';
import { RailColorPopover } from '@/components/RailColorPopover';
import { TemplateTabs } from '@/components/TemplateTabs';
import { SummaryStrip } from '@/components/SummaryStrip';
import {
  TIMELINE_RULER_COL,
  TimelineRulerAddCell,
  TimelineRulerGapCell,
  TimelineRulerRailCell,
} from '@/components/TimelineRuler';
import { RailEditCard } from '@/components/RailEditCard';
import { GapChip } from '@/components/GapChip';
import {
  EffectiveFromPicker,
  resolveEffectiveFromValue,
  type EffectiveFromValue,
} from '@/components/EffectiveFromPicker';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/primitives/DropdownMenu';

// ERD §5.4 Template Editor static mock (E1–E7).
//
// - No Save button. Edit session indicator + `⋯` menu at the top-right.
// - Sticky tab bar with 2px Template.color strip; summary strip below.
// - Left sticky 132px TimelineRuler; right main RailEditCard list.
// - Gap chips between adjacent Rails; dashed `+ Add Rail` tail row.

export function TemplateEditor() {
  const { t } = useTranslation('templates');
  const { templateKey } = useParams<{ templateKey?: string }>();
  const navigate = useNavigate();
  const templatesMap = useStore((s) => s.templates);
  // Pick the effective tab: URL param if it names a real template,
  // otherwise the first built-in (usually `workday`), else the first
  // existing template, else 'workday' as a bare fallback.
  const activeKey: TemplateKey = useMemo(() => {
    if (templateKey && templatesMap[templateKey]) return templateKey;
    const values = Object.values(templatesMap);
    const fallback =
      values.find((t) => t.isDefault) ?? values[0];
    return (fallback?.key ?? 'workday') as TemplateKey;
  }, [templateKey, templatesMap]);
  const setActiveKey = useCallback(
    (next: TemplateKey) => navigate(`/templates/${next}`),
    [navigate],
  );

  // --- session bookkeeping (ERD §5.3.1) ---
  const [sessionId, setSessionId] = useState<string | null>(null);
  const openEditSession = useStore((s) => s.openEditSession);
  const closeEditSession = useStore((s) => s.closeEditSession);
  useEffect(() => {
    let cancelled = false;
    let openedId: string | null = null;
    openEditSession('template-editor').then((s: EditSession) => {
      if (cancelled) {
        void closeEditSession(s.id);
        return;
      }
      openedId = s.id;
      setSessionId(s.id);
    });
    return () => {
      cancelled = true;
      if (openedId) void closeEditSession(openedId);
    };
  }, [openEditSession, closeEditSession]);

  // --- data read from store ---
  // Subscribe to raw maps; derive lists in a useMemo so the selector
  // doesn't create a fresh array reference on every action (which would
  // defeat Zustand's reference-equality short-circuit).
  const railsMap = useStore((s) => s.rails);
  const rails: Rail[] = useMemo(
    () =>
      Object.values(railsMap)
        .filter((r) => r.templateKey === activeKey)
        .sort((a, b) => a.startMinutes - b.startMinutes),
    [railsMap, activeKey],
  );
  const templates: StoreTemplate[] = useMemo(
    () => Object.values(templatesMap),
    [templatesMap],
  );
  const session = useStore((s) =>
    sessionId ? s.sessions[sessionId] : undefined,
  );
  const changeCount = session?.changeCount ?? 0;

  // --- Adapt Rail → EditableRail for the child components which were
  //     designed around the sample-data shape (startMin / endMin). Keeps
  //     the wire-up change contained. ---
  const sortedEditable: EditableRail[] = useMemo(
    () => rails.map(railToEditable),
    [rails],
  );
  const currentTemplate = useMemo<SampleTemplate>(() => {
    const tpl = templates.find((t) => t.key === activeKey);
    return {
      key: activeKey,
      label: tpl?.name ?? activeKey,
      color: (tpl?.color ?? 'slate') as SampleTemplate['color'],
      builtIn: tpl?.isDefault ?? false,
    };
  }, [templates, activeKey]);
  const templatesForTabs: SampleTemplate[] = useMemo(
    () =>
      templates.map((t) => ({
        // Store templates are dynamic (users can add custom keys post-
        // v0.3); the sample-data TemplateKey union is narrower. Casting
        // is safe because TemplateTabs only uses the key as an opaque
        // string for onSelect.
        key: t.key as SampleTemplate['key'],
        label: t.name,
        color: (t.color ?? 'slate') as SampleTemplate['color'],
        builtIn: t.isDefault,
      })),
    [templates],
  );

  // §10.5 Phase 4 · session-wide "apply edits from" picker. Default
  // mode is "today" (matches the v0.5.0 hardcoded behavior). When the
  // user flips it, every subsequent revision write inside this editor
  // session uses the chosen date as its `effectiveFrom`. Past dates
  // and any date strictly before the chosen one keep reading the prior
  // revision; today reads the prior revision too when the user picked
  // "明天起" or a future date.
  const [effectiveFromValue, setEffectiveFromValue] =
    useState<EffectiveFromValue>({ mode: 'today' });
  const effectiveFrom = useMemo(
    () => resolveEffectiveFromValue(effectiveFromValue),
    [effectiveFromValue],
  );

  const [focusRailId, setFocusRailId] = useState<string | undefined>();
  // Inline name-input bar for new/duplicate template (replaces
  // window.prompt, which is a silent no-op in the Tauri desktop
  // webview). Both the tabs' "+ 新建模板" and the TopBar "复制" open it,
  // prefilled with a default name.
  const [pendingCreate, setPendingCreate] = useState<{
    kind: 'blank' | 'duplicate';
    defaultName: string;
  } | null>(null);
  useEffect(() => {
    if (!focusRailId && sortedEditable[0]) {
      setFocusRailId(sortedEditable[0].id);
    }
  }, [sortedEditable, focusRailId]);

  const summary = useMemo(() => computeSummary(sortedEditable), [sortedEditable]);

  // --- store-backed mutations ---
  const updateRailAction = useStore((s) => s.updateRail);
  const createRailAction = useStore((s) => s.createRail);
  const deleteRailAction = useStore((s) => s.deleteRail);
  const upsertTemplateAction = useStore((s) => s.upsertTemplate);
  const deleteTemplateAction = useStore((s) => s.deleteTemplate);
  const undoEditSessionAction = useStore((s) => s.undoEditSession);
  // Reads used only by destructive actions; kept on the top level so
  // the handler closures don't have to reach back into store.getState.
  const calendarRules = useStore((s) => s.calendarRules);
  const tasks = useStore((s) => s.tasks);

  const mutate = (id: string, patch: Partial<EditableRail>) => {
    const railPatch = editablePatchToRail(patch);
    void updateRailAction(id, railPatch, sessionId ?? undefined, effectiveFrom);
  };

  // Rail deletion triggers ERD §10.3 purge: every habit bound to this
  // rail loses future pending auto-tasks carrying it. Both the rail
  // delete and the purges share the Template Editor session so undo
  // rolls the whole batch back in one step.
  const del = async (id: string) => {
    const state = useStore.getState();
    const affected = findAffectedFutureAutoTasksForRail(state, id);
    const railName = state.rails[id]?.name ?? id;
    if (affected.length > 0) {
      const ok = window.confirm(
        t('editor.deleteRailConfirm', { name: railName, count: affected.length }),
      );
      if (!ok) return;
    }
    await deleteRailAction(id, sessionId ?? undefined, effectiveFrom);
    if (affected.length > 0) {
      await purgeFutureAutoTasksForRail(id, sessionId ?? undefined);
    }
  };

  const duplicate = (id: string) => {
    const source = rails.find((r) => r.id === id);
    if (!source) return;
    const dup: Rail = {
      ...source,
      id: `${source.id}-dup-${Date.now()}`,
      name: t('copyName', { name: source.name }),
    };
    void createRailAction(dup, sessionId ?? undefined, effectiveFrom);
  };

  // ---- top-right ⋯ menu handlers (ERD §5.4 E1 / E7) ----

  const undoSession = async () => {
    if (!sessionId) return;
    await undoEditSessionAction(sessionId);
    // The session closed inside undoEditSession; open a fresh one so
    // subsequent edits can be grouped again.
    const next = await openEditSession('template-editor');
    setSessionId(next.id);
  };

  const resetToDefault = () => {
    if (!currentTemplate.builtIn) return;
    window.alert(t('editor.resetAlert'));
  };

  const createBlankTemplate = async (rawName: string) => {
    const name = rawName.trim();
    if (!name) return;
    const existingKeys = new Set(templates.map((t) => t.key));
    const newKey = uniqueTemplateKey(name, existingKeys);
    await upsertTemplateAction(
      { key: newKey, name, isDefault: false },
      sessionId ?? undefined,
      effectiveFrom,
    );
    navigate(`/templates/${newKey}`);
  };

  const duplicateTemplate = async (rawName: string) => {
    const name = rawName.trim();
    if (!name) return;
    const existingKeys = new Set(templates.map((t) => t.key));
    const newKey = uniqueTemplateKey(name, existingKeys);
    // Templates + rails under the same sessionId, so 撤销本次编辑 drops
    // both together if the user changes their mind.
    await upsertTemplateAction(
      {
        key: newKey,
        name,
        color: currentTemplate.color,
        isDefault: false,
      },
      sessionId ?? undefined,
      effectiveFrom,
    );
    const stamp = Date.now();
    let i = 0;
    for (const source of rails) {
      const dup: Rail = {
        ...source,
        id: `${source.id}-copy-${stamp}-${i}`,
        templateKey: newKey,
      };
      await createRailAction(dup, sessionId ?? undefined, effectiveFrom);
      i++;
    }
    navigate(`/templates/${newKey}`);
  };

  const changeTemplateColor = async (next: SampleTemplate['color']) => {
    if (next === currentTemplate.color) return;
    const tpl = templates.find((t) => t.key === activeKey);
    if (!tpl) return;
    await upsertTemplateAction(
      { ...tpl, color: next as Rail['color'] },
      sessionId ?? undefined,
      effectiveFrom,
    );
  };

  const deleteTemplate = async () => {
    if (currentTemplate.builtIn) return;
    // Safety 1: CalendarRule bindings. We refuse if any rule resolves
    // to this template — deleting would silently change how days
    // render. User has to edit the rule first.
    const boundRules = Object.values(calendarRules).filter((rule) => {
      if (rule.kind === 'cycle') {
        return (rule.value as { mapping: string[] }).mapping.includes(activeKey);
      }
      return (rule.value as { templateKey: string }).templateKey === activeKey;
    });
    if (boundRules.length > 0) {
      window.alert(
        t('editor.deleteBlockedByRules', {
          name: currentTemplate.label,
          count: boundRules.length,
        }),
      );
      return;
    }
    // Safety 2: scheduled tasks. Live tasks bound to rails under this
    // template would orphan their slot data. Same policy as Cycle
    // template switch — user unschedules first.
    const railIds = new Set(rails.map((r) => r.id));
    const liveBoundTasks = Object.values(tasks).filter(
      (t) =>
        t.status !== 'archived' &&
        t.status !== 'deleted' &&
        t.slot &&
        railIds.has(t.slot.railId),
    );
    if (liveBoundTasks.length > 0) {
      window.alert(
        t('editor.deleteBlockedByTasks', {
          name: currentTemplate.label,
          count: liveBoundTasks.length,
        }),
      );
      return;
    }
    const msg = t('editor.deleteConfirm', {
      name: currentTemplate.label,
      count: rails.length,
    });
    if (!window.confirm(msg)) return;
    await deleteTemplateAction(activeKey, sessionId ?? undefined, effectiveFrom);
    // Hop to another template so the page doesn't try to render the
    // deleted one. Prefer the default, else the first remaining.
    const remaining = templates.filter((t) => t.key !== activeKey);
    const next = remaining.find((t) => t.isDefault) ?? remaining[0];
    if (next) navigate(`/templates/${next.key}`);
  };

  const fillGap = (startMin: number, endMin: number) => {
    const usedColors = rails.map((r) => r.color);
    const id = `er-gap-${startMin}-${Date.now()}`;
    const color = pickColor(usedColors);
    const rail: Rail = {
      id,
      templateKey: activeKey,
      name: t('editor.newRailName'),
      startMinutes: startMin,
      durationMinutes: endMin - startMin,
      color,
      showInCheckin: true,
    };
    void createRailAction(rail, sessionId ?? undefined, effectiveFrom);
  };

  // Derive the sequence of rows + interleaved gap chips
  const rows: Array<
    | { kind: 'rail'; rail: EditableRail }
    | { kind: 'gap'; startMin: number; endMin: number; key: string }
  > = [];
  for (let i = 0; i < sortedEditable.length; i++) {
    rows.push({ kind: 'rail', rail: sortedEditable[i]! });
    if (i < sortedEditable.length - 1) {
      const cur = sortedEditable[i]!;
      const nxt = sortedEditable[i + 1]!;
      if (nxt.startMin > cur.endMin) {
        rows.push({
          kind: 'gap',
          startMin: cur.endMin,
          endMin: nxt.startMin,
          key: `gap-${cur.id}-${nxt.id}`,
        });
      }
    }
  }

  return (
    <div className="flex w-full flex-col px-10 xl:px-14">
      <TopBar
        changeCount={changeCount}
        template={currentTemplate}
        onUndoSession={undoSession}
        onReset={resetToDefault}
        onDuplicate={() =>
          setPendingCreate({
            kind: 'duplicate',
            defaultName: t('copyName', { name: currentTemplate.label }),
          })
        }
        onDelete={deleteTemplate}
        onChangeColor={changeTemplateColor}
      />

      <TemplateTabs
        templates={templatesForTabs}
        active={activeKey}
        onSelect={setActiveKey}
        onNew={() =>
          setPendingCreate({ kind: 'blank', defaultName: t('editor.newTemplateName') })
        }
      />

      {pendingCreate && (
        <TemplateNameInput
          key={`${pendingCreate.kind}|${pendingCreate.defaultName}`}
          defaultName={pendingCreate.defaultName}
          label={
            pendingCreate.kind === 'duplicate'
              ? t('editor.duplicateAsNew')
              : t('newTemplate')
          }
          onSubmit={(name) => {
            const pc = pendingCreate;
            setPendingCreate(null);
            const trimmed = name.trim();
            if (!trimmed) return;
            if (pc.kind === 'blank') void createBlankTemplate(trimmed);
            else void duplicateTemplate(trimmed);
          }}
          onCancel={() => setPendingCreate(null)}
        />
      )}

      <SummaryStrip rails={sortedEditable} />

      {/* §10.5 Phase 4 · "apply edits from" affordance. Default
          "今天起"; flip to "明天起" or a custom date when the user
          wants the next batch of edits to leave today's resolution
          untouched. */}
      <div className="flex items-center justify-end pt-3">
        <EffectiveFromPicker
          value={effectiveFromValue}
          onChange={setEffectiveFromValue}
        />
      </div>

      <div className="pt-6">
        <FirstRunBanner />
      </div>

      {/* Body: 2-column grid pairing each rail card with its time
          strip on the left. CSS Grid auto-sizes each row by the
          taller of the two cells, so the ruler stays locked to the
          card height regardless of content (notes, multi-line names
          etc.). Replaces the prior fixed-pixel time axis whose dot
          positions diverged from the right column once cards had
          natural heights. */}
      <div
        className="grid gap-x-6 gap-y-2 pt-6 pb-16"
        style={{ gridTemplateColumns: `${TIMELINE_RULER_COL} minmax(0, 1fr)` }}
      >
        {rows.map((row) =>
          row.kind === 'rail' ? (
            <RailRow
              key={row.rail.id}
              rail={row.rail}
              focused={row.rail.id === focusRailId}
              onFocus={() => setFocusRailId(row.rail.id)}
              siblings={sortedEditable}
              onChange={(patch) => mutate(row.rail.id, patch)}
              onDelete={() => {
                void del(row.rail.id);
              }}
              onDuplicate={() => duplicate(row.rail.id)}
            />
          ) : (
            <GapRow
              key={row.key}
              startMin={row.startMin}
              endMin={row.endMin}
              onFill={() => fillGap(row.startMin, row.endMin)}
            />
          ),
        )}

        <TimelineRulerAddCell />
        <AddRailRow onAdd={() => fillGap(summary.lastMin, summary.lastMin + 30)} />
      </div>
    </div>
  );
}

// Grid-row helpers — each component yields two siblings in source
// order so they fall into the parent grid's left/right columns.
// React.Fragment is the right tool but inlining as discrete <>...</>
// would hide the key on the rail variant; named components keep
// each row keyed cleanly.
function RailRow(props: {
  rail: EditableRail;
  focused: boolean;
  onFocus: () => void;
  siblings: EditableRail[];
  onChange: (patch: Partial<EditableRail>) => void;
  onDelete: () => void;
  onDuplicate: () => void;
}): JSX.Element {
  return (
    <>
      <TimelineRulerRailCell
        rail={props.rail}
        focused={props.focused}
        onFocus={props.onFocus}
      />
      <RailEditCard
        rail={props.rail}
        siblings={props.siblings}
        focused={props.focused}
        onFocus={props.onFocus}
        onChange={props.onChange}
        onDelete={props.onDelete}
        onDuplicate={props.onDuplicate}
      />
    </>
  );
}

function GapRow(props: {
  startMin: number;
  endMin: number;
  onFill: () => void;
}): JSX.Element {
  return (
    <>
      <TimelineRulerGapCell />
      <GapChip
        startMin={props.startMin}
        endMin={props.endMin}
        onFill={props.onFill}
      />
    </>
  );
}

// Inline name input for new / duplicate template. Replaces
// window.prompt (a silent no-op in the Tauri desktop webview). Opens
// prefilled + selected so Enter accepts the default name in one keypress;
// Esc / blur discard. IME-safe so Chinese names commit on the right Enter.
function TemplateNameInput({
  defaultName,
  label,
  onSubmit,
  onCancel,
}: {
  defaultName: string;
  label: string;
  onSubmit: (name: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation('templates');
  const [draft, setDraft] = useState(defaultName);
  const ime = useIme();
  return (
    <div className="flex items-center gap-2 pt-3">
      <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
        {label}
      </span>
      <input
        type="text"
        autoFocus
        value={draft}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={onCancel}
        onCompositionStart={ime.onCompositionStart}
        onCompositionEnd={ime.onCompositionEnd}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !ime.isComposing(e)) {
            e.preventDefault();
            onSubmit(draft);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
        }}
        placeholder={t('editor.namePlaceholder')}
        className="h-8 w-64 rounded-md border border-hairline/60 bg-surface-0 px-2.5 text-sm text-ink-primary outline-none placeholder:text-ink-tertiary focus:border-ink-secondary"
      />
    </div>
  );
}

function TopBar({
  changeCount,
  template,
  onUndoSession,
  onReset,
  onDuplicate,
  onDelete,
  onChangeColor,
}: {
  changeCount: number;
  template: SampleTemplate;
  onUndoSession: () => void;
  onReset: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onChangeColor: (next: SampleTemplate['color']) => void;
}) {
  const { t } = useTranslation('templates');
  const canUndo = changeCount > 0;
  return (
    <header className="sticky top-0 z-40 -mx-10 flex h-[52px] items-center justify-between gap-4 bg-surface-0 px-10 xl:-mx-14 xl:px-14">
      <div className="flex items-baseline gap-3">
        <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary">
          Template Editor
        </span>
        <span className="font-mono text-2xs uppercase tracking-widest text-ink-tertiary/60">
          §5.4
        </span>
      </div>
      <div className="flex items-center gap-3">
        <RailColorPopover value={template.color} onChange={onChangeColor} />
        <EditSessionIndicator
          changeCount={changeCount}
          onUndo={canUndo ? onUndoSession : undefined}
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Template menu"
              className="rounded-sm p-1 text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary data-[state=open]:bg-surface-2 data-[state=open]:text-ink-primary"
              title={t('menu.title')}
            >
              <MoreHorizontal className="h-4 w-4" strokeWidth={1.8} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[220px]">
            <DropdownMenuLabel>{t('menu.session')}</DropdownMenuLabel>
            <DropdownMenuItem
              disabled={!canUndo}
              onSelect={onUndoSession}
            >
              <Undo2
                className="h-3.5 w-3.5 text-ink-tertiary"
                strokeWidth={1.8}
              />
              <span className="flex-1">{t('menu.undo')}</span>
              <span className="font-mono text-2xs text-ink-tertiary">
                {canUndo ? t('menu.changes', { count: changeCount }) : t('menu.noChanges')}
              </span>
            </DropdownMenuItem>

            <DropdownMenuSeparator />

            <DropdownMenuLabel>{t('menu.template')}</DropdownMenuLabel>
            <DropdownMenuItem
              disabled={!template.builtIn}
              onSelect={onReset}
            >
              <RotateCcw
                className="h-3.5 w-3.5 text-ink-tertiary"
                strokeWidth={1.8}
              />
              <span className="flex-1">{t('menu.reset')}</span>
              {!template.builtIn && (
                <span className="font-mono text-2xs text-ink-tertiary">
                  {t('menu.builtInOnly')}
                </span>
              )}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onDuplicate}>
              <Copy
                className="h-3.5 w-3.5 text-ink-tertiary"
                strokeWidth={1.8}
              />
              <span className="flex-1">{t('menu.duplicate')}</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={template.builtIn}
              onSelect={onDelete}
              destructive
            >
              <Trash2
                className="h-3.5 w-3.5 text-ink-tertiary"
                strokeWidth={1.8}
              />
              <span className="flex-1">{t('menu.delete')}</span>
              {template.builtIn && (
                <span className="font-mono text-2xs text-ink-tertiary">
                  {t('menu.builtInLocked')}
                </span>
              )}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

function AddRailRow({ onAdd }: { onAdd: () => void }) {
  const { t } = useTranslation('templates');
  return (
    <button
      type="button"
      onClick={onAdd}
      className="mt-1 flex items-center justify-center gap-2 rounded-md border border-dashed border-ink-tertiary/40 bg-transparent px-4 py-3 text-sm text-ink-tertiary transition hover:border-ink-secondary hover:bg-surface-1 hover:text-ink-secondary"
    >
      <Plus className="h-3.5 w-3.5" strokeWidth={1.8} />
      {t('editor.addRail')}
    </button>
  );
}

// Derive a URL-safe template key from a user-entered name; append a
// numeric suffix if it collides with an existing key.
function uniqueTemplateKey(name: string, existing: Set<string>): string {
  const slug =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\p{Letter}\p{Number}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'template';
  if (!existing.has(slug)) return slug;
  for (let n = 2; n < 1000; n++) {
    const candidate = `${slug}-${n}`;
    if (!existing.has(candidate)) return candidate;
  }
  return `${slug}-${Date.now()}`;
}

// Picks a color different from both neighbors; fallback to least-used.
function pickColor(used: Rail['color'][]): Rail['color'] {
  const ALL: Rail['color'][] = [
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
  const counts = new Map<Rail['color'], number>();
  for (const c of ALL) counts.set(c, 0);
  for (const c of used) counts.set(c, (counts.get(c) ?? 0) + 1);
  let best = ALL[0]!;
  let bestCount = Number.POSITIVE_INFINITY;
  for (const c of ALL) {
    const n = counts.get(c) ?? 0;
    if (n < bestCount) {
      best = c;
      bestCount = n;
    }
  }
  return best;
}

// Rail (store shape) ↔ EditableRail (sample-data shape used by child
// components) adapters. The shape mismatch lives here so RailEditCard /
// TimelineRuler / SummaryStrip stay untouched.

function railToEditable(r: Rail): EditableRail {
  return {
    id: r.id,
    name: r.name,
    subtitle: r.subtitle,
    startMin: r.startMinutes,
    endMin: r.startMinutes + r.durationMinutes,
    color: r.color,
    showInCheckin: r.showInCheckin,
  };
}

function editablePatchToRail(patch: Partial<EditableRail>): Partial<Rail> {
  const next: Partial<Rail> = {};
  if (patch.name !== undefined) next.name = patch.name;
  if (patch.subtitle !== undefined) next.subtitle = patch.subtitle;
  if (patch.color !== undefined) next.color = patch.color;
  if (patch.showInCheckin !== undefined) next.showInCheckin = patch.showInCheckin;
  if (patch.startMin !== undefined) next.startMinutes = patch.startMin;
  if (patch.endMin !== undefined && patch.startMin !== undefined) {
    next.durationMinutes = patch.endMin - patch.startMin;
  } else if (patch.endMin !== undefined) {
    // Caller provided end but not start — caller passes current start
    // via a separate update if they want the start to shift; in practice
    // time-pill changes always send both.
    next.durationMinutes = undefined as unknown as number;
  }
  return next;
}
