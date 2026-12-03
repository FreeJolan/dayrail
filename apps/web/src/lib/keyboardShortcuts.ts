import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ParseKeys } from 'i18next';

// Vim-style bigraph shortcuts: press `g`, then a second key within
// 1.2s. Chosen over Cmd/Ctrl+digit because (a) zero browser conflicts,
// (b) doesn't steal keys from text inputs (we ignore when focus is
// on a control), (c) future page-local shortcuts can use bare keys
// without colliding. Most shortcuts navigate to a page; some toggle
// global UI (Backlog drawer).

/** `shell` namespace key for a shortcut's label. Labels are resolved
 *  where they render (ShortcutCheatsheet) so a language switch applies. */
export type ShortcutLabelKey = ParseKeys<'shell'>;

export type Shortcut =
  | { keys: string; labelKey: ShortcutLabelKey; path: string }
  | { keys: string; labelKey: ShortcutLabelKey; action: 'toggle-backlog' | 'open-proposals' };

export const SHORTCUTS: Shortcut[] = [
  { keys: 'g t', labelKey: 'shortcuts.global.today', path: '/' },
  { keys: 'g c', labelKey: 'shortcuts.global.cycle', path: '/cycle' },
  { keys: 'g l', labelKey: 'shortcuts.global.tasks', path: '/tasks' },
  { keys: 'g k', labelKey: 'shortcuts.global.calendar', path: '/calendar' },
  { keys: 'g p', labelKey: 'shortcuts.global.pending', path: '/pending' },
  { keys: 'g a', labelKey: 'shortcuts.global.proposals', action: 'open-proposals' },
  { keys: 'g r', labelKey: 'shortcuts.global.review', path: '/review' },
  { keys: 'g e', labelKey: 'shortcuts.global.templates', path: '/templates' },
  { keys: 'g s', labelKey: 'shortcuts.global.settings', path: '/settings' },
  { keys: 'g b', labelKey: 'shortcuts.global.backlog', action: 'toggle-backlog' },
];

/** Page-local shortcuts · purely for cheatsheet display. The actual
 *  handlers live on the page component (e.g. Pending.tsx subscribes
 *  to keydown directly so it can access local cursor state). Page
 *  shortcuts use bare keys (no `g` leader), they don't collide with
 *  the global bigraphs above because the leader is required there. */
export interface PageShortcut {
  page: string; // page id (the cheatsheet header names it)
  keys: string; // single key or space-separated combo
  labelKey: ShortcutLabelKey;
}

export const PAGE_SHORTCUTS: PageShortcut[] = [
  { page: 'Pending', keys: 'j', labelKey: 'shortcuts.page.next' },
  { page: 'Pending', keys: 'k', labelKey: 'shortcuts.page.prev' },
  { page: 'Pending', keys: 'd', labelKey: 'shortcuts.page.done' },
  { page: 'Pending', keys: 'x', labelKey: 'shortcuts.page.archive' },
  { page: 'Pending', keys: '.', labelKey: 'shortcuts.page.details' },
];

const LEADER_TIMEOUT_MS = 1200;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
}

export function useGlobalShortcuts(
  onOpenCheatsheet: () => void,
  onToggleBacklog: () => void,
  onOpenStaging: () => void,
): void {
  const navigate = useNavigate();

  // Callers pass freshly-built closures on every render (and `navigate`
  // changes identity on navigation). If those lived in the effect's dep
  // array, any re-render of the caller would tear the listener down and
  // silently reset an in-flight `g` leader (1.2s window) — shortcuts
  // would randomly swallow the second key. Latest-ref pattern instead:
  // the effect mounts the listener once, handlers stay fresh via a ref.
  const handlersRef = useRef({
    navigate,
    onOpenCheatsheet,
    onToggleBacklog,
    onOpenStaging,
  });
  useEffect(() => {
    handlersRef.current = {
      navigate,
      onOpenCheatsheet,
      onToggleBacklog,
      onOpenStaging,
    };
  });

  useEffect(() => {
    let leader: 'g' | null = null;
    let leaderTimer: number | null = null;

    const clearLeader = () => {
      leader = null;
      if (leaderTimer !== null) {
        window.clearTimeout(leaderTimer);
        leaderTimer = null;
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;

      // `?` (Shift+/) opens the cheatsheet without a leader.
      if (e.key === '?') {
        e.preventDefault();
        handlersRef.current.onOpenCheatsheet();
        return;
      }

      if (leader === 'g') {
        const bigraph = `g ${e.key.toLowerCase()}`;
        const match = SHORTCUTS.find((s) => s.keys === bigraph);
        clearLeader();
        if (match) {
          e.preventDefault();
          if ('path' in match) handlersRef.current.navigate(match.path);
          else if (match.action === 'toggle-backlog')
            handlersRef.current.onToggleBacklog();
          else if (match.action === 'open-proposals')
            handlersRef.current.onOpenStaging();
        }
        return;
      }

      if (e.key.toLowerCase() === 'g' && !e.shiftKey) {
        leader = 'g';
        leaderTimer = window.setTimeout(clearLeader, LEADER_TIMEOUT_MS);
      }
    };

    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      clearLeader();
    };
  }, []);
}

export function useCheatsheetToggle(): {
  open: boolean;
  show: () => void;
  hide: () => void;
} {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  return {
    open,
    show: () => setOpen(true),
    hide: () => setOpen(false),
  };
}
