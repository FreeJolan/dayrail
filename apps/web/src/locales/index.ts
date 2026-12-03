// ERD §9.7 — UI string catalogs. One JSON file per namespace per
// language; both languages must carry the same keys (enforced by
// `scripts/i18n.test.mjs`). Messages use ICU MessageFormat
// (`{name}`, `{count, plural, one {# Rail} other {# Rails}}`).
//
// The whole catalog is bundled statically: at this size it is smaller
// than the round-trip cost of lazy-loading per route.

import enAi from './en/ai.json';
import enBacklog from './en/backlog.json';
import enCalendar from './en/calendar.json';
import enCommon from './en/common.json';
import enCycle from './en/cycle.json';
import enEditor from './en/editor.json';
import enHabits from './en/habits.json';
import enPending from './en/pending.json';
import enProposals from './en/proposals.json';
import enReview from './en/review.json';
import enSettings from './en/settings.json';
import enShell from './en/shell.json';
import enSync from './en/sync.json';
import enTasks from './en/tasks.json';
import enTemplates from './en/templates.json';
import enToday from './en/today.json';
import zhAi from './zh-CN/ai.json';
import zhBacklog from './zh-CN/backlog.json';
import zhCalendar from './zh-CN/calendar.json';
import zhCommon from './zh-CN/common.json';
import zhCycle from './zh-CN/cycle.json';
import zhEditor from './zh-CN/editor.json';
import zhHabits from './zh-CN/habits.json';
import zhPending from './zh-CN/pending.json';
import zhProposals from './zh-CN/proposals.json';
import zhReview from './zh-CN/review.json';
import zhSettings from './zh-CN/settings.json';
import zhShell from './zh-CN/shell.json';
import zhSync from './zh-CN/sync.json';
import zhTasks from './zh-CN/tasks.json';
import zhTemplates from './zh-CN/templates.json';
import zhToday from './zh-CN/today.json';

const en = {
  ai: enAi,
  backlog: enBacklog,
  calendar: enCalendar,
  common: enCommon,
  cycle: enCycle,
  editor: enEditor,
  habits: enHabits,
  pending: enPending,
  proposals: enProposals,
  review: enReview,
  settings: enSettings,
  shell: enShell,
  sync: enSync,
  tasks: enTasks,
  templates: enTemplates,
  today: enToday,
};

const zhCN: typeof en = {
  ai: zhAi,
  backlog: zhBacklog,
  calendar: zhCalendar,
  common: zhCommon,
  cycle: zhCycle,
  editor: zhEditor,
  habits: zhHabits,
  pending: zhPending,
  proposals: zhProposals,
  review: zhReview,
  settings: zhSettings,
  shell: zhShell,
  sync: zhSync,
  tasks: zhTasks,
  templates: zhTemplates,
  today: zhToday,
};

export const resources = { en, 'zh-CN': zhCN } as const;

export type Namespace = keyof typeof en;
export const NAMESPACES = Object.keys(en) as Namespace[];
