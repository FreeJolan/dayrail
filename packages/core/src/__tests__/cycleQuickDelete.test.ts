// Cycle View quick delete (ERD §5.3 pill popover `[Delete]`). The view
// tags every mutation with its Edit Session id so ⤺ rolls the batch
// back — the delete paths have to join that session too.

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOP_LEVEL_MAPS } from '@dayrail/db/yjs';
import { getYDoc, useStore } from '..';
import { INBOX_LINE_ID, type Task } from '../types';

vi.mock('@dayrail/db/yjsPersistence', () => ({
  loadYDocBytes: async () => null,
  saveYDocBytes: async () => undefined,
  quarantineYDocBytes: async () => null,
}));

const SLOT = { cycleId: 'cycle-2026-12-07', date: '2026-12-08', railId: 'am' };

function taskShape(partial: Partial<Task> & { id: string }): Task {
  return {
    lineId: INBOX_LINE_ID,
    title: partial.id,
    order: 0,
    status: 'pending',
    ...partial,
  };
}

beforeAll(async () => {
  await useStore.getState().hydrate();
});

beforeEach(async () => {
  const doc = getYDoc();
  doc.transact(() =>
    TOP_LEVEL_MAPS.forEach((name) => doc.getMap(name).clear()),
  );
  useStore.setState({ sessions: {}, pendingShiftPrompt: null });
  await useStore.getState().createLine({
    id: INBOX_LINE_ID,
    name: 'Inbox',
    kind: 'project',
    status: 'active',
    isDefault: true,
    createdAt: 1,
  });
});

describe('Cycle quick delete joins the Edit Session', () => {
  it('deleteTask soft-deletes to Trash and session undo restores it', async () => {
    const s = useStore.getState;
    await s().createTask(taskShape({ id: 'task-q', slot: SLOT }));
    const session = await s().openEditSession('cycle-planner');

    await s().deleteTask('task-q', session.id);
    expect(s().tasks['task-q']).toMatchObject({ status: 'deleted' });
    expect(s().tasks['task-q']?.deletedAt).toBeTypeOf('string');

    await s().undoEditSession(session.id);
    expect(s().tasks['task-q']?.status).toBe('pending');
    expect(s().tasks['task-q']?.deletedAt).toBeUndefined();
    expect(s().tasks['task-q']?.slot).toEqual(SLOT);
  });

  it('deleteTask without a session stays outside any undo batch', async () => {
    const s = useStore.getState;
    await s().createTask(taskShape({ id: 'task-r' }));
    const session = await s().openEditSession('cycle-planner');

    await s().deleteTask('task-r');

    await s().undoEditSession(session.id);
    expect(s().tasks['task-r']?.status).toBe('deleted');
  });

  it('removing a split keeps the parent task and session undo brings the split back', async () => {
    const s = useStore.getState;
    await s().createTask(taskShape({ id: 'task-s', title: 'Build PC' }));
    const keep = await s().addTaskOccurrence('task-s', { label: 'Research' });
    const drop = await s().addTaskOccurrence('task-s', {
      label: 'Assemble',
      slot: SLOT,
    });
    const session = await s().openEditSession('cycle-planner');

    await s().removeTaskOccurrence(drop, session.id);
    expect(s().taskOccurrences[drop]).toBeUndefined();
    expect(s().taskOccurrences[keep]).toBeDefined();
    expect(s().tasks['task-s']?.status).toBe('pending');

    await s().undoEditSession(session.id);
    expect(s().taskOccurrences[drop]).toMatchObject({
      taskId: 'task-s',
      label: 'Assemble',
      slot: SLOT,
    });
  });
});
