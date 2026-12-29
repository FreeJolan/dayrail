import * as Dialog from '@radix-ui/react-dialog';
import { SchedulePopover } from './SchedulePopover';
import { formatNumber } from '@/i18n/format';
import { clsx } from 'clsx';
import {
  ArrowRight,
  ArrowUpRight,
  AlertTriangle,
  CalendarClock,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useDraggable } from '@dnd-kit/core';
import {
  INBOX_LINE_ID,
  effectiveExpectedWindow,
  expectedCycleRelation,
  projectExpectedWindow,
  selectAttentionIssues,
  useStore,
  type Line,
  type Task,
  type TaskOccurrence,
} from '@dayrail/core';
import {
  backlogItemId,
  backlogItemTitle,
  selectBacklogItems,
  type BacklogItem,
} from '@/pages/cycleFromStore';
import { useDragMirror } from '@/lib/dragMirror';
import { ResizableSidebar } from './ResizableSidebar';
import { TaskDetailDrawer } from '@/pages/Tasks';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from './primitives/Popover';
import { RAIL_COLOR_HEX } from './railColors';
import { useIme } from '@/lib/ime';
import { useTodayIso } from '@/lib/useTodayIso';
import type { PlanningCycleContext } from '@/lib/planningContext';
import { formatExpectedWindow } from '@/i18n/expectedWindow';
import { lineDisplayName } from '@/i18n/lineName';

// ERD §5.3 D8: persistent drag sources for Cycle and Today.
//
// Chunk 2 of the Cycle-View wire-up: reads live tasks from the store
// via `selectBacklogTasks` (open-status tasks with no slot + no
// active Ad-hoc). Drag-drop itself ships in chunk 3.

interface Props {
  open: boolean;
  onToggle: () => void;
  planningCycle: PlanningCycleContext;
}

type BacklogGroupBy = 'expected' | 'none' | 'priority' | 'project';

export function BacklogDrawer({ open, onToggle, planningCycle }: Props) {
  const { t } = useTranslation('backlog');
  const tasksMap = useStore((s) => s.tasks);
  const taskOccurrencesMap = useStore((s) => s.taskOccurrences);
  const linesMap = useStore((s) => s.lines);
  const adhocEventsMap = useStore((s) => s.adhocEvents);
  const createTask = useStore((s) => s.createTask);
  const deleteTask = useStore((s) => s.deleteTask);
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [groupBy, setGroupBy] = useState<BacklogGroupBy>('expected');
  // Per-group collapse state. Lives in component state (not store) —
  // backlog is a session-scoped tool surface; on next open the user
  // gets a fresh fully-expanded view, which fits the "no hidden
  // state" stance. Keys re-namespace by groupBy so flipping mode
  // doesn't leak collapse from one dimension to another.
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  // Reset whenever the grouping dimension changes — same key string
  // can mean different things across modes.
  useEffect(() => {
    setCollapsed(groupBy === 'expected' ? new Set(['expected-after']) : new Set());
  }, [groupBy]);
  const [detailTarget, setDetailTarget] = useState<{
    taskId: string;
    occurrenceId?: string;
    requestId: number;
  } | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<Task | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const onCyclePage = location.pathname === '/cycle';
  const projectNameOf = (lineId: string): string | undefined => {
    const line = linesMap[lineId];
    return line ? lineDisplayName(line) : undefined;
  };

  const handleQuickCreate = async (title: string, lineId: string) => {
    // Writes a pending task with no slot. Line defaults to Inbox but
    // the picker lets the user route to any active Project. Habits
    // are excluded — they don't accept hand-built tasks (§5.5.0).
    const maxOrder = Object.values(tasksMap)
      .filter((task) => task.lineId === lineId)
      .reduce((m, task) => Math.max(m, task.order), 0);
    await createTask({
      id: `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      lineId,
      title,
      order: maxOrder + 1,
      status: 'pending',
    });
    setAdding(false);
  };
  const openDetail = (taskId: string, occurrenceId?: string) => {
    setDetailTarget((prev) => ({
      taskId,
      ...(occurrenceId && { occurrenceId }),
      requestId: (prev?.requestId ?? 0) + 1,
    }));
  };
  const handleDeleteTask = (task: Task) => {
    setDeleteCandidate(task);
  };
  const confirmDeleteTask = () => {
    if (!deleteCandidate) return;
    void deleteTask(deleteCandidate.id);
    setDetailTarget((prev) =>
      prev?.taskId === deleteCandidate.id ? null : prev,
    );
    setDeleteCandidate(null);
  };

  // ERD §10.6 v0.11 — items are a discriminated union: either a bare
  // legacy Task, or a single TaskOccurrence (with its parent Task).
  // Title / note search and grouping operate on the parent Task's
  // fields (priority, lineId), with the title fallback going through
  // `backlogItemTitle` so occurrence labels surface correctly.
  const allItems = useMemo(
    () =>
      selectBacklogItems({
        tasks: tasksMap,
        taskOccurrences: taskOccurrencesMap,
        adhocEvents: adhocEventsMap,
      }),
    [tasksMap, taskOccurrencesMap, adhocEventsMap],
  );

  // dnd-kit "multipleContainers" pattern — when a backlog row is being
  // dragged AND its active has entered some cycle cell (mirror.activeCellKey
  // is set), the destination cell is rendering a SortableTaskPillRow for
  // the SAME id. Two registrations of one id in dnd-kit's manager → the
  // newer one (cell) "captures" the active and the source registration
  // is left orphaned; if the user then drops outside the cell the source
  // can never re-arm. Fix: unmount the source row during cross-container
  // drag so dnd-kit transfers the active cleanly to the cell. We DON'T
  // filter when activeCellKey is null (drag just started, hasn't entered
  // a cell yet) — keeping the source mounted ensures dnd-kit has the
  // initial registration anchored.
  const { mirror } = useDragMirror();
  const items = useMemo(() => {
    if (!mirror?.activeId || !mirror.activeCellKey) return allItems;
    const activeId = mirror.activeId;
    return allItems.filter((it) => backlogItemId(it) !== activeId);
  }, [allItems, mirror?.activeId, mirror?.activeCellKey]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((it) => {
      if (backlogItemTitle(it).toLowerCase().includes(q)) return true;
      if (it.task.note?.toLowerCase().includes(q)) return true;
      return false;
    });
  }, [items, query]);

  // Live local date — the drawer is mounted for the app's whole
  // lifetime (collapse only flips `open`), so a mount-time snapshot
  // would freeze overdue/attention checks on yesterday's date after
  // midnight in a resident desktop window.
  const today = useTodayIso();
  const attentionIssues = useMemo(
    () =>
      selectAttentionIssues(
        {
          lines: linesMap,
          tasks: tasksMap,
          taskOccurrences: taskOccurrencesMap,
          adhocEvents: adhocEventsMap,
        },
        today,
      ),
    [linesMap, tasksMap, taskOccurrencesMap, adhocEventsMap, today],
  );
  const attentionSubjectIds = useMemo(
    () => new Set(attentionIssues.map((issue) => issue.subjectId)),
    [attentionIssues],
  );

  // ERD §10.6 v0.11 — group runs of consecutive same-task occurrence
  // rows into a compound visual ("split-task" card with parent header
  // + per-occurrence sub-rows). Single legacy task rows render as the
  // existing simple card. The selectBacklogItems sort already keeps
  // same-task occurrences adjacent (priority + task.order ties), and
  // priority/project bucketing doesn't break that invariant since
  // occurrences inherit their parent's priority/lineId.
  type BacklogVisualGroup =
    | { kind: 'single-task'; task: Task; item: Extract<BacklogItem, { kind: 'task' }> }
    | {
        kind: 'split-task';
        task: Task;
        occurrences: Array<Extract<BacklogItem, { kind: 'occurrence' }>>;
      };
  const visuallyGroup = (rows: BacklogItem[]): BacklogVisualGroup[] => {
    const out: BacklogVisualGroup[] = [];
    let i = 0;
    while (i < rows.length) {
      const first = rows[i]!;
      if (first.kind === 'task') {
        out.push({ kind: 'single-task', task: first.task, item: first });
        i++;
        continue;
      }
      const taskId = first.task.id;
      const occs: Array<Extract<BacklogItem, { kind: 'occurrence' }>> = [];
      while (
        i < rows.length &&
        rows[i]!.kind === 'occurrence' &&
        rows[i]!.task.id === taskId
      ) {
        occs.push(rows[i] as Extract<BacklogItem, { kind: 'occurrence' }>);
        i++;
      }
      out.push({ kind: 'split-task', task: first.task, occurrences: occs });
    }
    return out;
  };

  // Backlog can be viewed flat or broken into sections. Group order
  // is deterministic so the drawer doesn't jitter across edits:
  //   - priority: P0 → P1 → P2 → 未设置 (priority lives on the parent Task)
  //   - project:  Inbox first (pinned), then Lines by name
  const groups = useMemo<
    Array<{ key: string; label: string; items: BacklogItem[] }>
  >(() => {
    if (groupBy === 'none' || filtered.length === 0) return [];
    if (groupBy === 'expected') {
      const order = [
        'expected-attention',
        'expected-current',
        'expected-before',
        'expected-none',
        'expected-after',
      ];
      const labels: Record<string, string> = {
        'expected-attention': t('groups.expected.attention'),
        'expected-current': t('groups.expected.current'),
        'expected-before': t('groups.expected.before'),
        'expected-none': t('groups.expected.none'),
        'expected-after': t('groups.expected.after'),
      };
      const buckets = new Map(order.map((key) => [key, [] as BacklogItem[]]));
      for (const item of filtered) {
        const effective = effectiveExpectedWindow(item.task, linesMap);
        const ownerId = effective?.ownerId;
        const relation = expectedCycleRelation(
          effective?.window ?? null,
          planningCycle.startDate,
          planningCycle.endDate,
        );
        const key =
          ownerId && attentionSubjectIds.has(ownerId)
            ? 'expected-attention'
            : `expected-${relation}`;
        buckets.get(key)?.push(item);
      }
      return order
        .filter((key) => buckets.get(key)!.length > 0)
        .map((key) => ({ key, label: labels[key]!, items: buckets.get(key)! }));
    }
    if (groupBy === 'priority') {
      const buckets = new Map<string, BacklogItem[]>();
      const order = ['P0', 'P1', 'P2', '__none'];
      for (const k of order) buckets.set(k, []);
      for (const it of filtered) {
        const key = it.task.priority ?? '__none';
        buckets.get(key)!.push(it);
      }
      return order
        .filter((k) => (buckets.get(k) ?? []).length > 0)
        .map((k) => ({
          key: k,
          label: k === '__none' ? t('groups.noPriority') : k,
          items: buckets.get(k)!,
        }));
    }
    // groupBy === 'project'
    const byLine = new Map<string, BacklogItem[]>();
    for (const it of filtered) {
      const arr = byLine.get(it.task.lineId) ?? [];
      arr.push(it);
      byLine.set(it.task.lineId, arr);
    }
    const entries = [...byLine.entries()];
    entries.sort(([a], [b]) => {
      if (a === INBOX_LINE_ID) return -1;
      if (b === INBOX_LINE_ID) return 1;
      const lineA = linesMap[a];
      const lineB = linesMap[b];
      const nameA = lineA ? lineDisplayName(lineA) : a;
      const nameB = lineB ? lineDisplayName(lineB) : b;
      return nameA.localeCompare(nameB);
    });
    return entries.map(([lineId, items]) => {
      const line = linesMap[lineId];
      return {
        key: lineId,
        label: line ? lineDisplayName(line) : t('groups.unknownProject'),
        items,
      };
    });
  }, [filtered, groupBy, linesMap, planningCycle, attentionSubjectIds, t]);

  const currentCycleCount = useMemo(
    () =>
      allItems.filter((item) => {
        const effective = effectiveExpectedWindow(item.task, linesMap);
        return (
          expectedCycleRelation(
            effective?.window ?? null,
            planningCycle.startDate,
            planningCycle.endDate,
          ) === 'current'
        );
      }).length,
    [allItems, linesMap, planningCycle],
  );
  const unstructuredProjectCues = useMemo(
    () =>
      Object.values(linesMap)
        .filter((line) => line.kind === 'project' && line.status === 'active')
        .filter((line) => {
          if (attentionSubjectIds.has(line.id)) return false;
          const window = projectExpectedWindow(line);
          if (
            expectedCycleRelation(
              window,
              planningCycle.startDate,
              planningCycle.endDate,
            ) !== 'current'
          ) {
            return false;
          }
          return !Object.values(tasksMap).some(
            (task) =>
              task.lineId === line.id &&
              task.status !== 'done' &&
              task.status !== 'archived' &&
              task.status !== 'deleted',
          );
        })
        .sort((a, b) => (a.plannedEnd ?? '').localeCompare(b.plannedEnd ?? '')),
    [linesMap, tasksMap, planningCycle, attentionSubjectIds],
  );

  return (
    <ResizableSidebar
      side="right"
      label={t('planning.title')}
      open={open}
      className="planning-canvas planning-backlog relative shrink-0"
    >
      <div
        className={clsx(
          'flex h-14 shrink-0 items-center',
          open ? 'gap-1.5 px-3' : 'justify-center',
        )}
      >
        <button
          type="button"
          onClick={onToggle}
          aria-label={t(open ? 'planning.close' : 'planning.open')}
          title={t(open ? 'planning.close' : 'planning.open')}
          aria-expanded={open}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary"
        >
          {open ? (
            <PanelRightClose className="h-4 w-4" strokeWidth={1.6} />
          ) : (
            <PanelRightOpen className="h-4 w-4" strokeWidth={1.6} />
          )}
        </button>
        {open && (
          <>
            <h2 className="shrink-0 text-[15px] font-semibold">{t('planning.title')}</h2>
            <span className="rounded-sm bg-surface-1 px-1.5 text-xs tabular-nums text-ink-secondary">
              {formatNumber(items.length)}
            </span>
            {currentCycleCount > 0 && (
              <span className="truncate text-[11px] text-ink-tertiary" title={t('header.currentCycle', { count: currentCycleCount })}>
                {t('header.currentCycle', { count: currentCycleCount })}
              </span>
            )}
            <span className="ml-auto" />
            <button
              type="button"
              onClick={() => setAdding((v) => !v)}
              aria-label={t('header.newTask')}
              title={t('header.newTaskHint')}
              className={clsx(
                'inline-flex size-7 shrink-0 items-center justify-center rounded-[8px] transition',
                adding
                  ? 'bg-surface-2 text-ink-primary'
                  : 'bg-cta-soft text-cta hover:bg-cta hover:text-cta-foreground',
              )}
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.8} />
            </button>
          </>
        )}
      </div>

      {open && (
        <>
          {adding && (
            <div className="px-4 pb-3">
              <QuickCreateInput
                linesMap={linesMap}
                onSubmit={handleQuickCreate}
                onCancel={() => setAdding(false)}
              />
            </div>
          )}

          <div className="px-3 pb-2.5">
            <label className="flex items-center gap-2 rounded-[8px] bg-surface-1 px-2.5 py-2 ring-1 ring-inset ring-hairline/30 focus-within:ring-cta">
              <Search
                className="h-3.5 w-3.5 text-ink-tertiary"
                strokeWidth={1.6}
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('search.placeholder')}
                aria-label={t('search.placeholder')}
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-tertiary focus-visible:ring-0 focus-visible:ring-offset-0"
              />
            </label>
          </div>

          <div className="flex items-center gap-1 px-3 pb-3">
            <GroupBySwitch value={groupBy} onChange={setGroupBy} />
            {groupBy !== 'none' && groups.length > 0 && (() => {
              const allCollapsed = groups.every((g) => collapsed.has(g.key));
              return (
                <button
                  type="button"
                  onClick={() => {
                    setCollapsed(
                      allCollapsed
                        ? new Set()
                        : new Set(groups.map((g) => g.key)),
                    );
                  }}
                  aria-label={allCollapsed ? t('groupBy.expandAll') : t('groupBy.collapseAll')}
                  title={allCollapsed ? t('groupBy.expandAll') : t('groupBy.collapseAll')}
                  className="inline-flex h-6 w-5 shrink-0 items-center justify-center rounded-sm text-ink-tertiary transition hover:bg-surface-2 hover:text-ink-primary"
                >
                  {allCollapsed ? (
                    <ChevronsDownUp
                      className="h-3.5 w-3.5 rotate-180"
                      strokeWidth={1.8}
                    />
                  ) : (
                    <ChevronsDownUp className="h-3.5 w-3.5" strokeWidth={1.8} />
                  )}
                </button>
              );
            })()}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto pb-3">
            {attentionIssues.length > 0 && (
              <div className="mx-4 mb-3 rounded-md bg-cta-soft px-3 py-2 text-ink-primary">
                <div className="flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.8} />
                  <span className="font-mono text-2xs uppercase tracking-widest">
                    {t('attention.title', { count: attentionIssues.length })}
                  </span>
                </div>
                <ul className="mt-1.5 flex flex-col gap-1">
                  {attentionIssues.slice(0, 4).map((issue) => {
                    const subjectLabel =
                      issue.subjectType === 'project'
                        ? projectNameOf(issue.subjectId)
                        : tasksMap[issue.subjectId]?.title;
                    return (
                      <li key={`${issue.subjectType}-${issue.subjectId}`}>
                        <button
                          type="button"
                          onClick={() => {
                            if (issue.subjectType === 'project') {
                              navigate(`/tasks/line/${issue.subjectId}`);
                            } else {
                              openDetail(issue.subjectId);
                            }
                          }}
                          className="flex w-full items-baseline gap-2 rounded-sm px-1 py-0.5 text-left transition hover:bg-surface-0/70"
                        >
                          <span className="min-w-0 flex-1 truncate text-xs font-medium">
                            {subjectLabel ?? t('attention.untitled')}
                          </span>
                          <span className="shrink-0 font-mono text-[9px] tabular-nums">
                            {issue.overdueDays
                              ? t('attention.overdue', { count: issue.overdueDays })
                              : t('attention.lateSchedules', {
                                  count: issue.lateSchedules.length,
                                })}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {unstructuredProjectCues.length > 0 && (
              <div className="mx-4 mb-3 rounded-md bg-surface-2/70 px-3 py-2">
                <div className="flex items-center gap-1.5 text-ink-secondary">
                  <CalendarClock className="h-3.5 w-3.5" strokeWidth={1.8} />
                  <span className="font-mono text-2xs uppercase tracking-widest">
                    {t('splitCue.title')}
                  </span>
                </div>
                <ul className="mt-1.5 flex flex-col gap-1">
                  {unstructuredProjectCues.map((project) => (
                    <li key={project.id}>
                      <button
                        type="button"
                        onClick={() => navigate(`/tasks/line/${project.id}`)}
                        className="flex w-full items-baseline gap-2 rounded-sm px-1 py-0.5 text-left transition hover:bg-surface-3"
                      >
                        <span className="min-w-0 flex-1 truncate text-xs text-ink-primary">
                          {lineDisplayName(project)}
                        </span>
                        <span className="shrink-0 font-mono text-[9px] text-ink-tertiary">
                          {formatExpectedWindow(projectExpectedWindow(project)!)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {filtered.length === 0 &&
            (attentionIssues.length > 0 || unstructuredProjectCues.length > 0) ? (
              <div className="flex-1" />
            ) : filtered.length === 0 ? (
              <div className="px-5 py-6 text-sm text-ink-tertiary">
                {query.trim() ? t('empty.noMatch') : t('empty.allScheduled')}
              </div>
            ) : groupBy === 'none' ? (
              <ul className="px-1">
                {visuallyGroup(filtered).map((g) => (
                  <li
                    key={
                      g.kind === 'single-task'
                        ? backlogItemId(g.item)
                        : `split-${g.task.id}`
                    }
                    className="px-2 py-1"
                  >
                    {g.kind === 'single-task' ? (
                      <BacklogCard
                        item={g.item}
                        projectName={projectNameOf(g.task.lineId)}
                        projectColor={linesMap[g.task.lineId]?.color}
                        onOpen={() => openDetail(g.task.id)}
                        onDelete={() => handleDeleteTask(g.task)}
                        expected={effectiveExpectedWindow(g.task, linesMap)}
                      />
                    ) : (
                      <BacklogTaskGroupCard
                        task={g.task}
                        occurrences={g.occurrences}
                        projectName={projectNameOf(g.task.lineId)}
                        projectColor={linesMap[g.task.lineId]?.color}
                        onOpen={() => openDetail(g.task.id)}
                        onOpenOccurrence={(occurrenceId) =>
                          openDetail(g.task.id, occurrenceId)
                        }
                        onDelete={() => handleDeleteTask(g.task)}
                        expected={effectiveExpectedWindow(g.task, linesMap)}
                      />
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="px-1">
                {groups.map((g) => {
                  const isCollapsed = collapsed.has(g.key);
                  return (
                    <section key={g.key} className="pb-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setCollapsed((prev) => {
                            const next = new Set(prev);
                            if (next.has(g.key)) next.delete(g.key);
                            else next.add(g.key);
                            return next;
                          });
                        }}
                        aria-expanded={!isCollapsed}
                        className="flex w-full items-baseline gap-2 rounded-sm px-2 pb-1 pt-1 text-left transition hover:bg-surface-2"
                      >
                        {isCollapsed ? (
                          <ChevronRight
                            aria-hidden
                            className="h-3 w-3 self-center text-ink-tertiary"
                            strokeWidth={1.8}
                          />
                        ) : (
                          <ChevronDown
                            aria-hidden
                            className="h-3 w-3 self-center text-ink-tertiary"
                            strokeWidth={1.8}
                          />
                        )}
                        <span className="max-w-full truncate text-[11px] text-ink-secondary">
                          {g.label}
                        </span>
                        <span className="text-[11px] tabular-nums text-ink-tertiary">
                          {formatNumber(g.items.length)}
                        </span>
                      </button>
                      {!isCollapsed && (
                        <ul className="flex flex-col">
                          {visuallyGroup(g.items).map((vg) => (
                            <li
                              key={
                                vg.kind === 'single-task'
                                  ? backlogItemId(vg.item)
                                  : `split-${vg.task.id}`
                              }
                              className="px-2 py-1"
                            >
                              {vg.kind === 'single-task' ? (
                                <BacklogCard
                                  item={vg.item}
                                  projectName={projectNameOf(vg.task.lineId)}
                                  projectColor={linesMap[vg.task.lineId]?.color}
                                  onOpen={() => openDetail(vg.task.id)}
                                  onDelete={() => handleDeleteTask(vg.task)}
                                  expected={effectiveExpectedWindow(vg.task, linesMap)}
                                />
                              ) : (
                                <BacklogTaskGroupCard
                                  task={vg.task}
                                  occurrences={vg.occurrences}
                                  projectName={projectNameOf(vg.task.lineId)}
                                  projectColor={linesMap[vg.task.lineId]?.color}
                                  onOpen={() => openDetail(vg.task.id)}
                                  onOpenOccurrence={(occurrenceId) =>
                                    openDetail(vg.task.id, occurrenceId)
                                  }
                                  onDelete={() => handleDeleteTask(vg.task)}
                                  expected={effectiveExpectedWindow(vg.task, linesMap)}
                                />
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  );
                })}
              </div>
            )}
          </div>
          <div className="border-t border-hairline/35 px-4 py-3 text-xs text-ink-secondary">
            {onCyclePage ? t('footer.dragHint') : location.pathname === '/' ? t('planning.todayHint') : (
              <button type="button" onClick={() => navigate('/cycle')}
                className="inline-flex items-center gap-1 rounded-sm hover:text-cta">
                {t('footer.goCycle')}
                <ArrowRight size={14} />
              </button>
            )}
          </div>
        </>
      )}

      {detailTarget &&
        tasksMap[detailTarget.taskId] &&
        createPortal(
          <TaskDetailDrawer
            task={tasksMap[detailTarget.taskId]!}
            line={linesMap[tasksMap[detailTarget.taskId]!.lineId]}
            highlightOccurrenceId={detailTarget.occurrenceId}
            highlightRequestId={detailTarget.requestId}
            onClose={() => setDetailTarget(null)}
          />,
          document.body,
        )}
      {deleteCandidate && (
        <BacklogDeleteConfirm
          task={deleteCandidate}
          onCancel={() => setDeleteCandidate(null)}
          onConfirm={confirmDeleteTask}
        />
      )}
    </ResizableSidebar>
  );
}

function BacklogDeleteConfirm({
  task,
  onCancel,
  onConfirm,
}: {
  task: Task;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation(['backlog', 'common']);
  return (
    <Dialog.Root open onOpenChange={(next) => { if (!next) onCancel(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[260] bg-black/30" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[261] w-[min(384px,90vw)] -translate-x-1/2 -translate-y-1/2 rounded-lg bg-surface-0 p-5 shadow-xl">
          <Dialog.Title className="max-h-[35vh] overflow-y-auto break-words text-base font-semibold">
            {t('deleteConfirm.title', { title: task.title || t('common:untitledTask') })}
          </Dialog.Title>
          <Dialog.Description className="mt-2 text-sm leading-relaxed text-ink-secondary">
            {t('deleteConfirm.body')}
          </Dialog.Description>
          <div className="mt-5 flex justify-end gap-2">
            <Dialog.Close className="rounded-md px-3 py-2 text-sm text-ink-secondary hover:bg-surface-2">
              {t('deleteConfirm.cancel')}
            </Dialog.Close>
            <button type="button" onClick={onConfirm}
              className="rounded-md bg-red-700 px-3 py-2 text-sm font-medium text-white hover:bg-red-800">
              {t('deleteConfirm.confirm')}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function GroupBySwitch({
  value,
  onChange,
}: {
  value: BacklogGroupBy;
  onChange: (v: BacklogGroupBy) => void;
}) {
  const { t } = useTranslation('backlog');
  const opts: Array<{ key: BacklogGroupBy; label: string }> = [
    { key: 'expected', label: t('groupBy.expected') },
    { key: 'none', label: t('groupBy.none') },
    { key: 'priority', label: t('groupBy.priority') },
    { key: 'project', label: t('groupBy.project') },
  ];
  return (
    <div role="group" aria-label={t('groupBy.label')} className="flex flex-1 rounded-[8px] bg-surface-1 p-0.5">
      {opts.map((o) => {
        const active = o.key === value;
        return (
          <button
            key={o.key}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.key)}
            className={clsx(
              'flex-1 whitespace-nowrap rounded-sm px-0.5 py-1 text-[11px] transition',
              active
                ? 'bg-surface-0 font-medium text-ink-primary shadow-sm'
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

// (Drag MIME removed in the dnd-kit migration — drag IDs now flow
// through `active.id` + `data.type === 'task'` instead of HTML5
// dataTransfer payloads.)

function QuickCreateInput({
  linesMap,
  onSubmit,
  onCancel,
}: {
  linesMap: Record<string, Line>;
  onSubmit: (title: string, lineId: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation('backlog');
  const [value, setValue] = useState('');
  const [lineId, setLineId] = useState<string>(INBOX_LINE_ID);
  const [pickerOpen, setPickerOpen] = useState(false);
  const ime = useIme();
  const targets = useMemo(
    () =>
      Object.values(linesMap)
        .filter((l) => l.status === 'active')
        // Habits reject hand-built tasks (§5.5.0). Inbox always first
        // so default case reads at the top of the list.
        .filter((l) => l.isDefault || l.kind === 'project')
        .sort((a, b) => {
          if (a.isDefault && !b.isDefault) return -1;
          if (!a.isDefault && b.isDefault) return 1;
          return a.name.localeCompare(b.name);
        }),
    [linesMap],
  );
  const currentLine = linesMap[lineId];
  const submit = () => {
    const trimmed = value.trim();
    if (!trimmed) return;
    onSubmit(trimmed, lineId);
  };
  return (
    <div className="flex flex-col gap-1.5">
      <input
        type="text"
        value={value}
        autoFocus
        placeholder={t('quickCreate.placeholder')}
        onChange={(e) => setValue(e.target.value)}
        onCompositionStart={ime.onCompositionStart}
        onCompositionEnd={ime.onCompositionEnd}
        onKeyDown={(e) => {
          // ime.isComposing covers both the Chromium fast path AND the
          // WKWebView race where compositionend fires before keydown.
          if (e.key === 'Enter' && !ime.isComposing(e)) {
            e.preventDefault();
            submit();
          } else if (e.key === 'Escape' && !ime.isComposing(e)) {
            // Composing Esc = cancel the IME candidate, not the form.
            e.preventDefault();
            onCancel();
          }
        }}
        className="h-8 w-full rounded-md border border-hairline/60 bg-surface-0 px-2 text-sm text-ink-primary outline-none transition focus:border-ink-secondary"
      />
      <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="inline-flex items-center gap-1 self-start rounded-sm px-1.5 py-0.5 max-w-full truncate text-[11px] text-ink-secondary transition hover:bg-surface-2 hover:text-ink-primary"
          >
            → {currentLine ? lineDisplayName(currentLine) : 'Inbox'}
            <ChevronDown className="h-3 w-3" strokeWidth={1.8} />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={4}
          className="max-h-[240px] w-[220px] overflow-y-auto p-1"
        >
          <ul className="flex flex-col">
            {targets.map((line) => {
              const active = line.id === lineId;
              return (
                <li key={line.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setLineId(line.id);
                      setPickerOpen(false);
                    }}
                    className={clsx(
                      'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition',
                      active ? 'bg-surface-2' : 'hover:bg-surface-2',
                    )}
                  >
                    {line.color && (
                      <span
                        aria-hidden
                        className="h-3 w-[3px] shrink-0 rounded-sm"
                        style={{
                          background:
                            RAIL_COLOR_HEX[
                              line.color as keyof typeof RAIL_COLOR_HEX
                            ] ?? RAIL_COLOR_HEX.slate,
                        }}
                      />
                    )}
                    <span className="min-w-0 flex-1 truncate">
                      {lineDisplayName(line)}
                    </span>
                    {line.isDefault && (
                      <span className="shrink-0 font-mono text-[9px] uppercase tracking-widest text-ink-tertiary">
                        inbox
                      </span>
                    )}
                    {active && (
                      <Check
                        className="h-3.5 w-3.5 text-ink-tertiary"
                        strokeWidth={2}
                      />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </PopoverContent>
      </Popover>
    </div>
  );
}

function BacklogCard({
  item,
  projectName,
  projectColor,
  onOpen,
  onDelete,
  expected,
}: {
  item: BacklogItem;
  projectName: string | undefined;
  projectColor: string | undefined;
  onOpen?: () => void;
  onDelete?: () => void;
  expected?: ReturnType<typeof effectiveExpectedWindow>;
}) {
  const { t } = useTranslation('backlog');
  const { task } = item;
  const accent = projectColor
    ? RAIL_COLOR_HEX[projectColor as keyof typeof RAIL_COLOR_HEX]
    : undefined;
  // ERD §10.6 v0.11 — `deferred` is a Task-level state; occurrences
  // can't be deferred. Only legacy task rows show the "以后" badge.
  const isDeferred = item.kind === 'task' && task.status === 'deferred';
  const title = backlogItemTitle(item);
  // For occurrence rows, render the parent Task title as a small
  // sub-line so the user sees the context — pure occurrence label
  // alone ("写正文") would be ambiguous when many tasks are split.
  const showParentTaskLine =
    item.kind === 'occurrence' &&
    item.occurrence.label?.trim() &&
    item.occurrence.label.trim() !== task.title;
  // dnd-kit drag source. Backlog pills are useDraggable (not useSortable):
  // they don't reorder among themselves via drag, just get dragged to
  // CycleView cells. App-level handleDragEnd (App.tsx) reads
  // `data.current.type = 'task'` and dispatches scheduleTaskToRail OR
  // scheduleTaskOccurrence based on whether `active.id` matches an
  // entry in taskOccurrences. PointerSensor's 4px activation constraint
  // (set in App.tsx) means a plain click on the card to open detail
  // doesn't accidentally start a drag.
  // Build a SlotTaskSummary preview so the multi-container mirror
  // (dragMirror.tsx) can render this pill inside a cycle cell during
  // drag without reaching back into the store. Backlog rows are
  // pending by definition.
  const dndId = backlogItemId(item);
  const summary = {
    rowId: dndId,
    taskId: task.id,
    ...(item.kind === 'occurrence' && {
      occurrenceId: item.occurrence.id,
    }),
    title,
    state: 'pending' as const,
    isAutoTask: false,
    hasNote: false,
    subItemsDone: 0,
    subItemsTotal: 0,
    ...(item.kind === 'occurrence' &&
      item.occurrence.percent != null && {
        milestonePercent: item.occurrence.percent,
      }),
    ...(item.kind === 'task' &&
      task.milestonePercent != null && {
        milestonePercent: task.milestonePercent,
      }),
    ...(task.priority && { priority: task.priority }),
  };
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: dndId,
    data: { type: 'task', source: 'backlog', summary },
  });
  return (
    <div className="group flex items-start rounded-[8px] bg-surface-1 p-2 hover:bg-surface-2">
      <button
        type="button"
        ref={setNodeRef}
        {...attributes}
        {...listeners}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') listeners?.onKeyDown?.(event);
        }}
        onClick={onOpen}
        title={isDeferred ? t('card.deferredHint') : t('card.dragHint')}
        className={clsx(
          'flex min-w-0 flex-1 cursor-grab items-start gap-2 text-left active:cursor-grabbing',
          isDragging && 'opacity-60',
        )}
      >
        {accent && (
          <span
            aria-hidden
            className="mt-0.5 h-3.5 w-[3px] shrink-0 rounded-sm"
            style={{ background: accent }}
          />
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-center gap-1.5">
            {isDeferred && (
              <ArrowUpRight
                aria-hidden
                className="h-3 w-3 shrink-0 text-ink-tertiary"
                strokeWidth={1.8}
              />
            )}
            <span title={title} className="line-clamp-3 text-sm leading-snug text-ink-primary [overflow-wrap:anywhere]">{title}</span>
          </span>
          {showParentTaskLine && (
            <span className="truncate text-2xs text-ink-tertiary">
              {task.title}
            </span>
          )}
          <span className="flex flex-wrap items-center gap-1.5">
            {task.priority && (
              <span
                className={clsx(
                  'inline-flex h-3.5 min-w-[1.25rem] items-center justify-center rounded-sm px-1 font-mono text-[10px] font-medium',
                  task.priority === 'P0' && 'bg-red-100 text-red-800',
                  task.priority === 'P1' && 'bg-amber-100 text-amber-900',
                  task.priority === 'P2' && 'bg-slate-200 text-slate-700',
                )}
              >
                {task.priority}
              </span>
            )}
            {item.kind === 'occurrence' && item.occurrence.percent != null && (
              <span className="font-mono text-2xs tabular-nums text-ink-secondary">
                {item.occurrence.percent}%
              </span>
            )}
            {projectName && (
              <span className="max-w-full truncate text-[11px] text-ink-secondary">
                {projectName}
              </span>
            )}
            {expected && (
              <span className={clsx(
                'inline-flex items-center gap-1 font-mono text-[9px] tabular-nums text-ink-tertiary',
                expected.inherited && 'opacity-80',
              )}>
                <CalendarClock className="h-2.5 w-2.5" strokeWidth={1.8} />
                {formatExpectedWindow(expected.window)}
                {expected.inherited && ` · ${t('card.inheritedFromProject')}`}
              </span>
            )}
            {item.kind === 'occurrence' && (
              <span className="rounded-sm bg-surface-2 px-1 py-0.5 font-mono text-[10px] uppercase tracking-widest text-ink-tertiary">
                {t('card.split')}
              </span>
            )}
            {isDeferred && (
              <span className="rounded-sm bg-surface-2 px-1 py-0.5 font-mono text-[10px] uppercase tracking-widest text-ink-tertiary">
                {t('card.later')}
              </span>
            )}
          </span>
        </span>
      </button>
      <ScheduleButton task={task} {...(item.kind === 'occurrence' && { occurrence: item.occurrence })} />
      {onDelete && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          aria-label={t('card.delete')}
          title={t('card.moveToTrash')}
          className="shrink-0 rounded-sm p-1 text-ink-tertiary opacity-0 transition hover:bg-surface-3 hover:text-red-500 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"
        >
          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
        </button>
      )}
    </div>
  );
}

// ERD §10.6 v0.11 — compound card for an occurrence-managed Task with
// one or more unscheduled occurrences in the Backlog. Header carries
// the parent Task title + project + priority + 切分 count; sub-rows
// are the individual draggable occurrences. Header itself is NOT a
// drag source (the user drags individual occurrences onto slots);
// clicking the header (or any sub-row) opens the parent Task detail
// drawer.
function BacklogTaskGroupCard({
  task,
  occurrences,
  projectName,
  projectColor,
  onOpen,
  onOpenOccurrence,
  onDelete,
  expected,
}: {
  task: Task;
  occurrences: Array<Extract<BacklogItem, { kind: 'occurrence' }>>;
  projectName: string | undefined;
  projectColor: string | undefined;
  onOpen?: () => void;
  onOpenOccurrence?: (occurrenceId: string) => void;
  onDelete?: () => void;
  expected?: ReturnType<typeof effectiveExpectedWindow>;
}) {
  const { t } = useTranslation('backlog');
  const accent = projectColor
    ? RAIL_COLOR_HEX[projectColor as keyof typeof RAIL_COLOR_HEX]
    : undefined;
  return (
    <div className="overflow-hidden rounded-md bg-surface-1">
      <div className="group/header flex items-start gap-1 px-2 py-2 transition hover:bg-surface-2">
        <button
          type="button"
          onClick={onOpen}
          className="flex min-w-0 flex-1 items-start gap-2 text-left"
          title={t('card.openDetails')}
        >
          {accent && (
            <span
              aria-hidden
              className="mt-0.5 h-3.5 w-[3px] shrink-0 rounded-sm"
              style={{ background: accent }}
            />
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-sm leading-snug text-ink-primary">
              {task.title}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {task.priority && (
                <span
                  className={clsx(
                    'inline-flex h-3.5 min-w-[1.25rem] items-center justify-center rounded-sm px-1 font-mono text-[10px] font-medium',
                    task.priority === 'P0' && 'bg-red-100 text-red-800',
                    task.priority === 'P1' && 'bg-amber-100 text-amber-900',
                    task.priority === 'P2' && 'bg-slate-200 text-slate-700',
                  )}
                >
                  {task.priority}
                </span>
              )}
              {projectName && (
                <span className="max-w-full truncate text-[11px] text-ink-secondary">
                  {projectName}
                </span>
              )}
              {expected && (
                <span className="inline-flex items-center gap-1 font-mono text-[9px] tabular-nums text-ink-tertiary">
                  <CalendarClock className="h-2.5 w-2.5" strokeWidth={1.8} />
                  {formatExpectedWindow(expected.window)}
                  {expected.inherited && ` · ${t('card.inheritedFromProject')}`}
                </span>
              )}
              <span className="rounded-sm bg-surface-2 px-1 py-0.5 font-mono text-[10px] uppercase tracking-widest text-ink-tertiary">
                {t('card.splitCount', { count: occurrences.length })}
              </span>
            </div>
          </div>
        </button>
        {onDelete && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            aria-label={t('card.delete')}
            title={t('card.moveToTrash')}
            className="shrink-0 rounded-sm p-1 text-ink-tertiary opacity-0 transition hover:bg-surface-3 hover:text-red-500 group-hover/header:opacity-100 group-focus-within/header:opacity-100 focus-visible:opacity-100"
          >
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
          </button>
        )}
      </div>
      <ul className="flex flex-col border-t border-hairline/40">
        {occurrences.map((it) => (
          <li key={it.occurrence.id}>
            <BacklogOccurrenceSubRow
              task={task}
              occurrence={it.occurrence}
              onOpen={() => onOpenOccurrence?.(it.occurrence.id)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function BacklogOccurrenceSubRow({
  task,
  occurrence,
  onOpen,
}: {
  task: Task;
  occurrence: TaskOccurrence;
  onOpen?: () => void;
}) {
  const { t } = useTranslation('backlog');
  const title =
    (occurrence.label?.trim() && occurrence.label.trim().length > 0
      ? occurrence.label.trim()
      : task.title) || task.title;
  const summary = {
    rowId: occurrence.id,
    taskId: task.id,
    occurrenceId: occurrence.id,
    title,
    state: 'pending' as const,
    isAutoTask: false,
    hasNote: false,
    subItemsDone: 0,
    subItemsTotal: 0,
    ...(occurrence.percent != null && { milestonePercent: occurrence.percent }),
    ...(task.priority && { priority: task.priority }),
  };
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: occurrence.id,
    data: { type: 'task', source: 'backlog', summary },
  });
  return (
    <div className="group flex items-center gap-1 px-2 hover:bg-surface-2">
      <button
        type="button"
        ref={setNodeRef}
        {...attributes}
        {...listeners}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') listeners?.onKeyDown?.(event);
        }}
        onClick={onOpen}
        title={t('card.occurrenceHint')}
        className={clsx(
          'flex min-w-0 flex-1 cursor-grab items-center gap-2 py-1.5 text-left active:cursor-grabbing',
          isDragging && 'opacity-60',
        )}
      >
        <span
          aria-hidden
          className="ml-1 h-3 w-[2px] shrink-0 rounded-sm bg-hairline/70"
        />
        <span className="min-w-0 flex-1 truncate text-xs leading-snug text-ink-primary">
          {title}
        </span>
        {occurrence.percent != null && (
          <span className="shrink-0 font-mono text-2xs tabular-nums text-ink-tertiary">
            {occurrence.percent}%
          </span>
        )}
      </button>
      <ScheduleButton task={task} occurrence={occurrence} />
    </div>
  );
}


function ScheduleButton({ task, occurrence }: { task: Task; occurrence?: TaskOccurrence }) {
  const { t } = useTranslation('backlog');
  const label = t('planning.schedule', { title: occurrence?.label || task.title });
  return (
    <SchedulePopover side="left" task={task} {...(occurrence && { occurrence })}>
      <button type="button" aria-label={label} title={label}
        className="shrink-0 rounded-sm p-1 text-ink-tertiary hover:bg-surface-0 hover:text-cta">
        <CalendarPlus size={14} strokeWidth={1.8} />
      </button>
    </SchedulePopover>
  );
}
