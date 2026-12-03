// The built-in Inbox line is created at first boot with a name in the
// UI language of that moment, and that name syncs to other devices.
// Display it in the *current* UI language as long as the user hasn't
// renamed it. Stored data is never rewritten.

import { INBOX_LINE_ID, type Line } from '@dayrail/core';
import i18n from './index';

const DEFAULT_INBOX_NAMES = new Set(['随手记', 'Inbox']); // i18n-ignore — stored default names

export function lineDisplayName(line: Pick<Line, 'id' | 'name'>): string {
  if (line.id === INBOX_LINE_ID && DEFAULT_INBOX_NAMES.has(line.name.trim())) {
    return i18n.t('common:inboxName');
  }
  return line.name;
}

/** Name to store when creating the Inbox on this device. */
export function defaultInboxName(): string {
  return i18n.t('common:inboxName');
}
