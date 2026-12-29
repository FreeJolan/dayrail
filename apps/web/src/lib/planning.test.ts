import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getYDoc,
  INBOX_LINE_ID,
  selectTodayTimeline,
  useStore,
  type Task,
} from '@dayrail/core';
import { TOP_LEVEL_MAPS } from '@dayrail/db/yjs';
import { backlogItemId, selectBacklogItems } from '../pages/cycleFromStore';
import { scheduleRails } from './scheduleRails';
import { cycleColumns } from './cycleColumns';
import { appendToToday } from './todayDrop';

vi.mock('@dayrail/db/yjsPersistence', () => ({
  loadYDocBytes: async () => null,
  saveYDocBytes: async () => undefined,
  quarantineYDocBytes: async () => null,
}));

describe('Cycle scrollport', () => {
  it.each([
    [960, 56, 264, 8, 36, 3],
    [1280, 184, 280, 16, 56, 4],
    [1280, 56, 280, 16, 56, 5],
    [1440, 184, 280, 16, 56, 5],
  ])('fits complete days at %i px with %i px navigation', (width, nav, backlog, gaps, padding, expected) => {
    const inner = width - nav - backlog - gaps - padding;
    const columns = cycleColumns(inner, 5);
    expect(columns.day).toBeGreaterThanOrEqual(142);
    expect(columns.label + expected * columns.day).toBeCloseTo(inner);
    expect(columns.total).toBeCloseTo(columns.label + 5 * columns.day);
  });

  it.each([15, 16, 17, 20])('allows for a %i px persistent scrollbar at 1280 px', (scrollbar) => {
    const inner = 1280 - 56 - 280 - 16 - 56 - scrollbar;
    const columns = cycleColumns(inner, 5);
    expect(columns.label).toBeGreaterThanOrEqual(136);
    expect(columns.day).toBeGreaterThanOrEqual(142);
    expect(columns.total).toBeCloseTo(inner);
  });

  it('caps short sections and keeps long sections scrollable', () => {
    expect(cycleColumns(900, 2).day).toBe(216);
    expect(cycleColumns(450, 7).total).toBeGreaterThan(450);
    expect(cycleColumns(260, 1).day).toBe(142);
  });
});

const state = useStore.getState;
const date = '2026-12-29';
const slot = { date, railId: 'reading', cycleId: 'cycle-' + date };
const backlog = () => selectBacklogItems(state()).map(backlogItemId);
const create = (id: string, patch: Partial<Task> = {}) => state().createTask({
  id, lineId: INBOX_LINE_ID, title: id, order: 0, status: 'pending', ...patch,
});
const rows = () => selectTodayTimeline(state(), date)
  .find((r) => r.rail.id === slot.railId)!.entries.map((e) => (e.occurrence ?? e.task).id);

describe('Backlog to Today with an in-memory document', () => {
  beforeAll(async () => {
    await state().hydrate();
  });
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(date + 'T10:00:00'));
    const doc = getYDoc();
    doc.transact(() => TOP_LEVEL_MAPS.forEach((key) => doc.getMap(key).clear()));
    useStore.setState({ pendingShiftPrompt: null });
    await state().upsertTemplate({ key: 'workday', name: 'Weekday', isDefault: true });
    await state().upsertTemplate({ key: 'restday', name: 'Weekend', isDefault: false });
    for (const id of ['reading', 'break', 'weekend']) {
      await state().createRail({
        id, name: id, templateKey: id === 'weekend' ? 'restday' : 'workday',
        startMinutes: 540, durationMinutes: 60, showInCheckin: true, color: 'teal',
      });
    }
  });
  afterEach(async () => {
    vi.useRealTimers();
    expect(Object.keys(state().sessions)).toHaveLength(0);
  });

  it('appends after an ordered split, keeps completed tasks last, and undoes only this drop', async () => {
    await create('incoming');
    await create('first', { slot, slotOrder: 3 });
    await create('already-done', { slot, status: 'done', slotOrder: 0 });
    await create('parent');
    const split = await state().addTaskOccurrence('parent', { label: 'Section' });
    await state().scheduleTaskOccurrence(split, slot);
    expect(rows()).toEqual(['first', split, 'already-done']);
    const move = await appendToToday('incoming', date, slot.railId);
    expect(rows()).toEqual(['first', split, 'incoming', 'already-done']);
    expect(backlog()).not.toContain('incoming');
    expect(state().tasks.first?.slotOrder).toBe(3);
    expect(state().tasks['already-done']?.slotOrder).toBe(0);
    expect(state().taskOccurrences[split]?.slotOrder).toBe(4);
    expect(state().tasks.incoming?.slotOrder).toBe(5);
    await state().updateTask('first', { title: 'New title' });
    expect(await move!.undo()).toBe(true);
    expect(state().tasks.first).toMatchObject({ title: 'New title', slotOrder: 3 });
    expect(state().taskOccurrences[split]?.slotOrder).toBeUndefined();
    expect(backlog()).toContain('incoming');
  });

  it('keeps the visible order of pending rows without rewriting deferred or archived rows', async () => {
    await create('existing', { slot, status: 'in-progress' });
    await create('priority', { slot, priority: 'P0' });
    await create('deferred', { slot, status: 'deferred', slotOrder: 9 });
    await create('archived', { slot, status: 'archived' });
    await create('new');
    const before = rows();
    const move = await appendToToday('new', date, slot.railId);
    expect(rows()).toEqual(['existing', 'priority', 'new', 'deferred', 'archived']);
    expect(state().tasks.deferred?.slotOrder).toBe(9);
    expect(state().tasks.archived?.slotOrder).toBeUndefined();
    expect(await move!.undo()).toBe(true);
    expect(rows()).toEqual(before);
    expect(state().tasks.existing?.slotOrder).toBeUndefined();
  });

  it('schedules only the chosen occurrence, and restores its siblings unchanged', async () => {
    await create('parent');
    const a = await state().addTaskOccurrence('parent', { label: 'A' });
    const b = await state().addTaskOccurrence('parent', { label: 'B' });
    const move = await appendToToday(b, date, slot.railId);
    expect(rows()).toEqual([b]);
    expect(backlog()).toEqual([a]);
    expect(state().tasks.parent?.slot).toBeUndefined();
    expect(await move!.undo()).toBe(true);
    expect(backlog().sort()).toEqual([a, b].sort());
  });

  it('preserves all three splits and the completed record through a move, unschedule, trash and restore', async () => {
    await create('map');
    const done = await state().addTaskOccurrence('map', { label: 'Walk the route' });
    const sketch = await state().addTaskOccurrence('map', { label: 'Sketch' });
    const check = await state().addTaskOccurrence('map', { label: 'Check place names' });
    await state().scheduleTaskOccurrence(done, slot);
    await state().completeTaskOccurrence(done);
    const record = state().taskOccurrences[done];
    expect(record?.status).toBe('done');
    const move = await appendToToday(sketch, date, slot.railId);
    await move!.close();
    expect(backlog()).toEqual([check]);
    const tomorrow = { ...slot, date: '2026-12-30', cycleId: 'cycle-2026-12-30' };
    await state().scheduleTaskOccurrence(sketch, tomorrow);
    await state().scheduleTaskOccurrence(check, slot);
    await state().scheduleTaskOccurrence(check, null);
    expect(backlog()).toEqual([check]);
    await state().deleteTask('map');
    expect(backlog()).toEqual([]);
    expect(rows()).toEqual([]);
    await state().restoreTask('map');
    expect(backlog()).toEqual([check]);
    expect(state().taskOccurrences[sketch]?.slot).toEqual(tomorrow);
    expect(state().taskOccurrences[done]).toEqual(record);
    expect(rows()).toEqual([done]);
  });

  it('restores the prior slot, deferred timestamp and reschedule history on undo', async () => {
    const oldSlot = { ...slot, date: '2026-12-28', cycleId: 'cycle-2026-12-28' };
    const original = { slot: oldSlot, status: 'deferred' as const, deferredAt: '2026-12-28T12:30:00' };
    await create('later', original);
    const move = await appendToToday('later', date, slot.railId);
    expect(state().tasks.later).toMatchObject({ slot, status: 'pending' });
    expect(Object.keys(state().shifts)).toHaveLength(1);
    expect(await move!.undo()).toBe(true);
    expect(state().tasks.later).toMatchObject(original);
    expect(state().shifts).toEqual({});
    expect(state().pendingShiftPrompt).toBeNull();
  });

  it('rejects a stale drag across midnight and an inactive or deleted rail', async () => {
    await create('a');
    await state().deleteRail('break');
    for (const target of ['break', 'weekend', 'missing']) {
      expect(await appendToToday('a', date, target)).toBeNull();
    }
    vi.setSystemTime(new Date('2026-12-30T00:00:01'));
    expect(await appendToToday('a', date, slot.railId)).toBeNull();
    expect(state().tasks.a?.slot).toBeUndefined();
  });

  it('rejects a drag when both the clock and the rendered target roll over at midnight', async () => {
    await create('overnight');
    const tomorrow = '2026-12-30';
    vi.setSystemTime(new Date(tomorrow + 'T00:01:00'));
    const drop = await appendToToday('overnight', tomorrow, slot.railId, date);
    await drop?.close();
    expect(drop).toBeNull();
    expect(backlog()).toContain('overnight');
    expect(state().tasks.overnight?.slot).toBeUndefined();
  });

  it('ignores a stale order from a slot that a task or split has already left', async () => {
    const otherDay = { ...slot, date: '2026-12-30', cycleId: 'cycle-2026-12-30' };
    await create('other', { slot: otherDay, slotOrder: 12 });
    await create('parent');
    const split = await state().addTaskOccurrence('parent', { label: 'Moved' });
    await state().scheduleTaskOccurrence(split, { ...slot, railId: 'break' });
    await create('unscheduled');
    await create('stays', { slot });
    await state().setSlotTaskOrder(slot, ['other', split, 'unscheduled', 'stays']);
    expect(state().tasks.other?.slotOrder).toBe(12);
    expect(state().taskOccurrences[split]?.slotOrder).toBeUndefined();
    expect(state().tasks.unscheduled?.slotOrder).toBeUndefined();
    expect(state().tasks.stays?.slotOrder).toBe(3);
  });

  it('only offers the Rails effective on the chosen date, including historical revisions', async () => {
    const tomorrow = '2026-12-30';
    await state().updateRail('reading', { name: 'Later', startMinutes: 800 }, undefined, tomorrow);
    await state().deleteRail('break', undefined, tomorrow);
    const choices = (on: string) => scheduleRails(state(), on, 'workday').map((r) => r.name);
    expect(choices('2026-12-28')).toEqual([]);
    expect(choices(date)).toEqual(['reading', 'break']);
    expect(choices(tomorrow)).toEqual(['Later']);
    expect(scheduleRails(state(), date, 'restday').map((r) => r.id)).toEqual(['weekend']);
    expect(scheduleRails(state(), '', null)).toEqual([]);
  });

  it('rejects free-time tasks, already scheduled rows and trash, and preserves split recovery', async () => {
    await create('free');
    await state().scheduleTaskFreeTime('free', { date, startMinutes: 360, durationMinutes: 30 });
    await create('scheduled', { slot });
    await create('parent');
    const split = await state().addTaskOccurrence('parent', { label: 'A' });
    await state().deleteTask('parent');
    for (const id of ['free', 'scheduled', split, 'parent', 'unknown']) {
      expect(await appendToToday(id, date, 'break')).toBeNull();
    }
    expect(state().tasks.scheduled?.slot).toEqual(slot);
    expect(Object.values(state().adhocEvents)[0]?.status).toBe('active');
    await state().restoreTask('parent');
    expect(backlog()).toEqual([split]);
  });

  it('keeps the previous drop when the next one is undone', async () => {
    await create('one');
    await create('two');
    const first = await appendToToday('one', date, slot.railId);
    const second = await appendToToday('two', date, slot.railId);
    await first!.close();
    expect(await second!.undo()).toBe(true);
    expect(rows()).toEqual(['one']);
    expect(backlog()).toEqual(['two']);
  });

  it('does not reverse a subsequent reschedule or completion', async () => {
    await create('moved');
    const move = await appendToToday('moved', date, slot.railId);
    await state().scheduleTaskToRail('moved', { ...slot, railId: 'break' });
    expect(await move!.undo()).toBe(false);
    expect(state().tasks.moved?.slot?.railId).toBe('break');
    await create('done');
    const done = await appendToToday('done', date, slot.railId);
    await state().updateTask('done', { status: 'done' });
    expect(await done!.undo()).toBe(false);
    expect(state().tasks.done?.status).toBe('done');
  });

  it('rolls back the slot if persisting the order fails', async () => {
    await create('a');
    const failure = vi.spyOn(state(), 'setSlotTaskOrder').mockRejectedValueOnce(new Error('order'));
    try {
      await expect(appendToToday('a', date, slot.railId)).rejects.toThrow('order');
      expect(backlog()).toContain('a');
      expect(rows()).toEqual([]);
    } finally {
      failure.mockRestore();
    }
  });
});
