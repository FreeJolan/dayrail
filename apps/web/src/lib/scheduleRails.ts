import { railFromRevision, railsActiveOn, type DayRailState } from '@dayrail/core';

// A Rail's current mirror can differ from what the chosen date actually uses.
export function scheduleRails(
  state: Pick<DayRailState, 'railRevisions' | 'railTombstones'>,
  date: string,
  templateKey: string | null,
) {
  if (!date) return [];
  return railsActiveOn(state, date)
    .filter(({ revision }) => !templateKey || revision.templateKey === templateKey)
    .map(({ revision }) => railFromRevision(revision))
    .sort((a, b) => a.startMinutes - b.startMinutes);
}
