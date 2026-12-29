import { safeStorageGet, safeStorageRemove, safeStorageSet } from './safeStorage';

export type SidebarSide = 'left' | 'right';

const settings = {
  left: { key: 'dayrail.sidenav.width', min: 168, max: 320 },
  right: { key: 'dayrail.backlog.width', min: 248, max: 480 },
};

export function sidebarBounds(side: SidebarSide, viewport: number) {
  const { min, max } = settings[side];
  const compact = viewport < 1120;
  const initial = side === 'left' ? 184 : compact ? 264 : 280;
  // Reserve 480 px for the main view and two 8 px gutters. Independent
  // limits keep the opposite divider still, even with both panes at maximum.
  const room = viewport - 480 - 16;
  let limit = room * (side === 'left' ? 0.4 : 0.6);
  if (compact) {
    // Navigation overlays the canvas. Below 781 px the Backlog does too.
    if (side === 'left') limit = viewport - 40;
    else limit = viewport <= 780 ? viewport - 64 : viewport - 56 - 8 - 448;
  }
  const upper = Math.max(0, Math.min(max, Math.floor(limit)));
  return { min: Math.min(min, upper), max: upper, initial };
}

export function fitWidth(value: number, bounds: { min: number; max: number }) {
  return Math.max(bounds.min, Math.min(bounds.max, Math.round(value)));
}

export function moveDivider(side: SidebarSide, width: number, deltaX: number) {
  return side === 'left' ? width + deltaX : width - deltaX;
}

export function readWidth(side: SidebarSide) {
  const { key, min, max } = settings[side];
  const width = Number(safeStorageGet(key));
  return Number.isInteger(width) && width >= min && width <= max ? width : null;
}

export function saveWidth(side: SidebarSide, width: number | null) {
  const { key } = settings[side];
  if (width === null) safeStorageRemove(key);
  else safeStorageSet(key, String(width));
}
