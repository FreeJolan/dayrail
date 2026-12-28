import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { refresh, type OutputDataset } from './refresh';

const dataset: OutputDataset = JSON.parse(readFileSync(
  new URL('../../apps/web/src/data/holidays/zh-CN.json', import.meta.url), 'utf8',
));
const empty = { ...dataset, events: [] };
const feed = (year: number) => ({
  year,
  days: [
    { date: `${year}-01-01`, name: '元旦', isOffDay: true },
    { date: `${year}-01-31`, name: '春节', isOffDay: false },
    { date: `${year}-10-01`, name: '国庆节、中秋节', isOffDay: true },
  ],
});

test('the shipped calendar covers the 2027 year boundary and Sunday makeup day', () => {
  const kind = (date: string) => dataset.events.find(e => e.date === date)?.kind;
  assert.equal(kind('2027-01-01'), 'holiday');
  assert.equal(kind('2027-01-31'), 'makeup-workday');
  assert.equal(kind('2027-02-05'), 'holiday');
  assert.equal(kind('2027-01-04'), undefined);
});

test('the window rolls forward without rewriting history or duplicating events', async () => {
  const previous = { ...dataset, events: dataset.events.filter(e => e.date < '2028') };
  const load = async (year: number) => feed(year);
  const next = await refresh(previous, '2028-11-30', load);
  assert.deepEqual(next.events.filter(e => e.date < '2028'), previous.events);
  assert.equal(next.events.filter(e => e.date === '2029-10-01').length, 2);
  assert.ok(next.events.some(e => e.date === '2029-01-31' && e.kind === 'makeup-workday'));
  assert.deepEqual(await refresh(next, '2028-12-01', load), next);
});

test('an unpublished year is skipped until the deadline, never dropped or partially added', async () => {
  for (const missing of [null, { year: 2027, days: [] }]) {
    const load = async (year: number) => year === 2026 ? feed(year) : missing;
    const result = await refresh(empty, '2026-09-01', load);
    assert.ok(result.events.every(e => e.date.startsWith('2026-')));
    await assert.rejects(refresh(dataset, '2026-09-01', load), /Missing.*2027/);
    await assert.rejects(refresh(empty, '2026-12-15', load), /Missing.*2027/);
  }
  await assert.rejects(refresh(empty, '2026-01-01', async () => null), /Missing.*2026/);
});

test('invalid or incomplete feeds fail before publication', async () => {
  const run = (days: ReturnType<typeof feed>['days']) =>
    refresh(empty, '2027-11-01', async year => ({ year, days }));
  const days = feed(2027).days;
  await assert.rejects(run(days.slice(1)), /Incomplete/);
  await assert.rejects(run([...days, ...days]), /duplicate/);
  await assert.rejects(run([...days, { date: '2027-02-30', name: '春节', isOffDay: true }]), /Invalid/);
  await assert.rejects(run(feed(2028).days), /Invalid/);
});
