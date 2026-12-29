import {
  railAtDate,
  selectActiveTemplateKey,
  selectScheduleTasks,
  selectTodayTimeline,
  toIsoDate,
  useStore,
} from '@dayrail/core';
import { backlogItemId, selectBacklogItems } from '../pages/cycleFromStore';

// A drop owns a short-lived undo session. The store tracks writes by origin,
// including slot order, deferred state, free-time backing and shift records.
export async function appendToToday(
  rowId: string,
  date: string,
  railId: string,
  startedOn: string | null = date,
) {
  // The timeline can re-render for the next day before the pointer is released.
  if (startedOn !== date) return null;
  const store = useStore.getState();
  const session = await store.openEditSession('today-drop');
  const close = () => store.closeEditSession(session.id);
  const rollback = async () => {
    const shift = useStore.getState().pendingShiftPrompt;
    const count = await store.undoEditSession(session.id);
    if (shift && shift.id !== store.pendingShiftPrompt?.id && !useStore.getState().shifts[shift.id]) {
      store.ackShiftPrompt(shift.id);
    }
    return count > 0;
  };
  try {
    // Resolve again on release. Midnight, a template edit or a remote change
    // can invalidate either end of a gesture.
    const state = useStore.getState();
    const rail = railAtDate(state, railId, date);
    const item = selectBacklogItems(state).find((i) => backlogItemId(i) === rowId);
    if (!item || !rail || date !== toIsoDate() ||
        rail.templateKey !== selectActiveTemplateKey(state, date)) {
      await close();
      return null;
    }

    // Keep sparse manual ranks intact. Only pending rows without an order
    // need a rank for the new row to follow them in the visible timeline.
    const timeline = selectTodayTimeline({ ...state, tasks: selectScheduleTasks(state) }, date);
    const target = timeline.find((r) => r.rail.id === railId);
    const tail: string[] = [];
    let startAt = 0;
    for (const entry of target?.entries ?? []) {
      const row = entry.occurrence ?? entry.task;
      if (row.id === rowId) continue;
      if (row.slotOrder != null) startAt = Math.max(startAt, row.slotOrder + 1);
      else if (row.status === 'pending' || row.status === 'in-progress') tail.push(row.id);
    }
    const slot = { date, railId, cycleId: 'cycle-' + date };
    if (item.kind === 'occurrence') {
      await store.scheduleTaskOccurrence(rowId, slot, session.id);
    } else {
      await store.scheduleTaskToRail(rowId, slot, session.id);
    }
    await store.setSlotTaskOrder(slot, [...tail, rowId], session.id, startAt);
    const after = useStore.getState();
    const status = (after.taskOccurrences[rowId] ?? after.tasks[rowId])?.status;
    const undo = async () => {
      const latest = useStore.getState();
      const parent = latest.tasks[item.task.id];
      const row = item.kind === 'occurrence' ? latest.taskOccurrences[rowId] : parent;
      if (!parent || parent.status === 'deleted' || !row || row.status !== status ||
          row.slot?.railId !== railId || row.slot.date !== date || row.slotOrder !== startAt + tail.length) {
        await close();
        return false;
      }
      return rollback();
    };
    return { name: rail.name, undo, close };
  } catch (error) {
    await rollback();
    throw error;
  }
}

export type TodayDrop = NonNullable<Awaited<ReturnType<typeof appendToToday>>>;
