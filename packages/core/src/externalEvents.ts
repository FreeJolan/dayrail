// ERD §14 · External event sources.
//
// Calendar rules resolve from enabled regional schedules and user day
// notes. The selected template also drives automatic habit scheduling.

import type {
  ExternalEvent,
  HolidayDataset,
  HolidayDatasetEvent,
  UserDayNote,
  UserProfile,
} from './types';

// Re-exported so callers (selectors / UI) reading the registry can
// type their kind-pass arrays without re-importing from types.
export type { HolidayDatasetEvent } from './types';

// ============ Holiday dataset registry ============
//
// Views subscribe to dataset changes. The registry is synchronous for
// selectors and remains separate from the user's sync stream.

let holidayDatasetRegistry: Map<string, HolidayDataset> = new Map();

/** Replace the registry atomically at boot or after a refresh. */
export function setHolidayDatasets(datasets: HolidayDataset[]): void {
  const next = new Map<string, HolidayDataset>();
  for (const ds of datasets) {
    next.set(ds.regionCode, ds);
  }
  holidayDatasetRegistry = next;
}

/** All loaded region codes — used by the Settings region picker so it
 *  doesn't hard-code the bundle list. */
export function listHolidayRegions(): string[] {
  return Array.from(holidayDatasetRegistry.keys()).sort();
}

/** UI may want the human-readable region name from outside core. */
export function getHolidayDatasetDisplayName(
  regionCode: string,
  uiLocale: string,
): string | null {
  const ds = holidayDatasetRegistry.get(regionCode);
  if (!ds) return null;
  return ds.displayName[uiLocale] ?? ds.displayName.en ?? regionCode;
}

// ============ ExternalEvent shaping helpers ============

/** ERD §14.3. Map a UserDayNote into the unified `ExternalEvent`
 *  shape rendered by every surface (Cycle View / Calendar / Today
 *  Track / Review). */
export function userNoteToExternal(note: UserDayNote): ExternalEvent {
  const meta: Record<string, unknown> = { createdAt: note.createdAt };
  if (note.color !== undefined) meta.color = note.color;
  return {
    sourceId: `user:note:${note.id}`,
    date: note.date,
    label: note.label,
    kind: 'user-note',
    meta,
  };
}

function holidayEventToExternal(
  ev: HolidayDatasetEvent,
  regionCode: string,
  uiLocale: string,
): ExternalEvent {
  const firstKey = Object.keys(ev.label)[0];
  const fallback = firstKey ? ev.label[firstKey] ?? '' : '';
  return {
    sourceId: `holidays:${regionCode}`,
    date: ev.date,
    label: ev.label[uiLocale] ?? ev.label.en ?? fallback,
    kind: ev.kind,
    regionCode,
  };
}

// ============ Date selectors ============

/** ERD §14.1. The single render-layer entry point. Aggregates all
 *  external sources for `date`. Returns events in **render-priority
 *  order** (most user-relevant first):
 *
 *   1. user-notes (createdAt asc) — most personal, takes the
 *      visible-chip slots on overflow-capped surfaces (e.g. Calendar
 *      cell footer's 3-chip cap).
 *   2. holidays + observances (within bundle, in declared order;
 *      across regions, alpha by region code) — global context.
 *   3. makeup-workdays — warning / contextual; least prominent.
 *   4. ICS subscriptions — v0.9+ (§14.4 parked).
 *
 *  This ordering choice is documented in ERD §14.3's
 *  multi-attribute-display section: when a day has both `父亲节` and
 *  the user's `李明生日`, the personal note should win the prominent
 *  slot, not the public observance the user already knows about. */
export function selectExternalEventsOn(
  date: string,
  opts: {
    enabledHolidayRegions: string[];
    userDayNotes: Record<string, UserDayNote>;
    uiLocale?: string;
  },
): ExternalEvent[] {
  const out: ExternalEvent[] = [];
  const uiLocale = opts.uiLocale ?? 'zh-CN';

  // 1. User-defined day notes — most personal; lead the stack.
  const matchingNotes: UserDayNote[] = [];
  for (const note of Object.values(opts.userDayNotes)) {
    if (note.date === date) matchingNotes.push(note);
  }
  matchingNotes.sort((a, b) => a.createdAt - b.createdAt);
  for (const note of matchingNotes) out.push(userNoteToExternal(note));

  // 2-4. Holidays / observances / makeup-workdays — three passes by
  //      kind priority so the render order is deterministic regardless
  //      of how the bundled dataset declares them.
  const sortedRegions = [...opts.enabledHolidayRegions].sort();
  const KIND_PASSES: Array<HolidayDatasetEvent['kind']> = [
    'holiday',
    'observance',
    'makeup-workday',
  ];
  for (const passKind of KIND_PASSES) {
    for (const regionCode of sortedRegions) {
      const ds = holidayDatasetRegistry.get(regionCode);
      if (!ds) continue;
      for (const ev of ds.events) {
        if (ev.date === date && ev.kind === passKind) {
          out.push(holidayEventToExternal(ev, regionCode, uiLocale));
        }
      }
    }
  }

  // 4. ICS subscriptions — v0.9+ (§14.4 parked).

  return out;
}

/** Convenience: just the user notes on a date, sorted createdAt asc.
 *  Used by the Calendar popover's "notes" section where the editor
 *  needs the underlying entities (id / color), not just labels. */
export function selectUserDayNotesOn(
  date: string,
  userDayNotes: Record<string, UserDayNote>,
): UserDayNote[] {
  const out: UserDayNote[] = [];
  for (const note of Object.values(userDayNotes)) {
    if (note.date === date) out.push(note);
  }
  out.sort((a, b) => a.createdAt - b.createdAt);
  return out;
}

/** Resolve `userProfile.enabledHolidayRegions` with a sane default of
 *  `[]` so callers don't have to null-check the singleton on first
 *  hydrate. */
export function resolveEnabledHolidayRegions(
  userProfile: UserProfile | null,
): string[] {
  return userProfile?.enabledHolidayRegions ?? [];
}
