import { afterEach, describe, expect, it, vi } from 'vitest';
import { fitWidth, moveDivider, readWidth, saveWidth, sidebarBounds } from './sidebarWidth';
import { cycleColumns } from './cycleColumns';

describe('Planning sidebar widths', () => {
  afterEach(() => {
    saveWidth('left', null);
    saveWidth('right', null);
    vi.unstubAllGlobals();
  });

  it.each([
    [1440, 184, 280],
    [1120, 184, 280],
    [1119, 184, 264],
    [780, 184, 264],
  ])('retains the original defaults at %i px', (viewport, left, right) => {
    expect(sidebarBounds('left', viewport).initial).toBe(left);
    expect(sidebarBounds('right', viewport).initial).toBe(right);
  });

  it('moves each edge in the direction of the pointer or arrow key', () => {
    expect(moveDivider('left', 184, 48)).toBe(232);
    expect(moveDivider('left', 184, -8)).toBe(176);
    expect(moveDivider('right', 280, 24)).toBe(256);
    expect(moveDivider('right', 280, -8)).toBe(288);
  });

  it('clamps both edges without letting the canvas disappear', () => {
    for (const viewport of [1120, 1150, 1200, 1280, 1440, 1920]) {
      const left = sidebarBounds('left', viewport);
      const right = sidebarBounds('right', viewport);
      expect(fitWidth(-10, left)).toBe(168);
      expect(fitWidth(100, right)).toBe(248);
      const canvas = viewport - 16 - fitWidth(10000, left) - fitWidth(10000, right);
      expect(canvas).toBeGreaterThanOrEqual(480);
      const columns = cycleColumns(canvas - 56, 7);
      expect(columns.day).toBeGreaterThanOrEqual(142);
      expect(columns.label + columns.day).toBeLessThanOrEqual(canvas - 56);
    }
  });

  it('keeps a usable canvas beside a docked Backlog and an exposed edge beside overlays', () => {
    for (const viewport of [781, 800, 960, 1119]) {
      expect(viewport - 56 - 8 - sidebarBounds('right', viewport).max).toBeGreaterThanOrEqual(448);
      expect(sidebarBounds('right', viewport).max).toBeGreaterThanOrEqual(264);
    }
    for (const viewport of [280, 320, 375, 780]) {
      expect(sidebarBounds('left', viewport).max).toBeLessThanOrEqual(viewport - 40);
      expect(sidebarBounds('right', viewport).max).toBeLessThanOrEqual(viewport - 64);
    }
  });

  it('preserves both preferred widths through a narrow window and resets independently', () => {
    saveWidth('left', 310);
    saveWidth('right', 456);
    const narrow = sidebarBounds('right', 960);
    expect(fitWidth(readWidth('right')!, narrow)).toBeLessThan(456);
    expect(fitWidth(readWidth('right')!, sidebarBounds('right', 1440))).toBe(456);
    saveWidth('right', null);
    expect(readWidth('right')).toBeNull();
    expect(readWidth('left')).toBe(310);
  });

  it('only touches the local width keys, never open state or unrelated storage', () => {
    const entries = new Map([['dayrail.sidenav.collapsed', '1'], ['dayrail.backlog.open', '0']]);
    vi.stubGlobal('window', { localStorage: {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    } });
    saveWidth('left', 232);
    saveWidth('right', 360);
    saveWidth('right', null);
    expect(Object.fromEntries(entries)).toEqual({
      'dayrail.sidenav.collapsed': '1', 'dayrail.backlog.open': '0', 'dayrail.sidenav.width': '232',
    });
  });

  it('ignores corrupt values and works in memory when storage is blocked', () => {
    for (const raw of ['', '-2', '234.2', '420px', 'Infinity', '50000']) {
      vi.stubGlobal('window', { localStorage: { getItem: () => raw } });
      expect(readWidth('left')).toBeNull();
      expect(readWidth('right')).toBeNull();
    }
    vi.stubGlobal('window', { get localStorage() { throw new Error('blocked'); } });
    saveWidth('right', 320);
    expect(readWidth('right')).toBe(320);
    saveWidth('right', null);
    expect(readWidth('right')).toBeNull();
  });
});
