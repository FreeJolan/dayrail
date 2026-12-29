import { useHolidayDataset } from '@/lib/holidayUpdates';
import { useMemo } from 'react';
import { selectScheduleTasks, useStore } from '@dayrail/core';

export function useScheduleTasks() {
  const holidays = useHolidayDataset();
  const tasks = useStore(s => s.tasks);
  const railRevisions = useStore(s => s.railRevisions);
  const railTombstones = useStore(s => s.railTombstones);
  const calendarRules = useStore(s => s.calendarRules);
  const calendarRuleRevisions = useStore(s => s.calendarRuleRevisions);
  const calendarRuleTombstones = useStore(s => s.calendarRuleTombstones);
  const userDayNotes = useStore(s => s.userDayNotes);
  const userProfile = useStore(s => s.userProfile);
  return useMemo(() => selectScheduleTasks({
    tasks, railRevisions, railTombstones, calendarRules,
    calendarRuleRevisions, calendarRuleTombstones, userDayNotes, userProfile,
  }), [
    holidays, tasks, railRevisions, railTombstones, calendarRules,
    calendarRuleRevisions, calendarRuleTombstones, userDayNotes, userProfile,
  ]);
}
