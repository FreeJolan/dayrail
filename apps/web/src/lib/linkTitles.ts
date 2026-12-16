// ERD §15.16 — bare links in Markdown render as their page titles.
//
// The note keeps the URL exactly as typed; only the rendered view
// swaps the visible text, once a title is known. Titles come from the
// desktop shell (`resolve_link_title`) because the webview can't read
// other origins. The web / PWA build has no such path and keeps
// showing the URL.
//
// The cache is per device (localStorage) and never synced: a title is
// derived, re-fetchable data, and another device may not be able to
// reach the page at all (intranet links).

import { useEffect, useSyncExternalStore } from 'react';
import { isTauriRuntime } from './versionUpdateContext';

const STORAGE_KEY = 'dayrail.linkTitles.v1';
const MAX_ENTRIES = 500;
/** A cached title keeps showing; past this age it's re-fetched in the
 *  background so renamed pages catch up. */
const REFRESH_AFTER_MS = 24 * 60 * 60 * 1000;
/** After a failed fetch, wait this long before trying the URL again. */
const RETRY_AFTER_MS = 15 * 60 * 1000;
/** The href must stay unchanged this long before a fetch starts, so
 *  the live preview doesn't fetch every prefix of a URL being typed. */
const SETTLE_MS = 600;

interface CachedTitle {
  title: string;
  fetchedAt: number;
}

const titles = loadTitles();
const failedAt = new Map<string, number>();
const inflight = new Set<string>();
const listeners = new Set<() => void>();

/** The page title for `href`, or undefined while unknown (show the
 *  URL). Starts a fetch when the cache has nothing fresh. */
export function useLinkTitle(href: string): string | undefined {
  const enabled = isTauriRuntime();
  const title = useSyncExternalStore(subscribe, () =>
    enabled ? titles.get(href)?.title : undefined,
  );
  useEffect(() => {
    if (!enabled || !needsFetch(href)) return;
    const timer = window.setTimeout(() => void fetchTitle(href), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [enabled, href]);
  return title;
}

/** Whether a link's text is just its own URL — what a bare pasted link
 *  becomes after GFM autolinking (`https://…`, `www.…`, `<https://…>`).
 *  Links with their own text (`[text](url)`) keep that text. */
export function isBareLink(text: string, href: string): boolean {
  if (!/^https?:/i.test(href)) return false;
  return (
    sameUrl(text, href) ||
    (/^www\./i.test(text) && sameUrl(`http://${text}`, href))
  );
}

function sameUrl(a: string, b: string): boolean {
  if (a === b) return true;
  // The parser percent-encodes non-ASCII characters in the href but
  // not in the visible text.
  try {
    return new URL(a).href === new URL(b).href;
  } catch {
    return false;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function needsFetch(href: string): boolean {
  if (inflight.has(href)) return false;
  const now = Date.now();
  const failed = failedAt.get(href);
  if (failed != null && now - failed < RETRY_AFTER_MS) return false;
  const cached = titles.get(href);
  return cached == null || now - cached.fetchedAt > REFRESH_AFTER_MS;
}

async function fetchTitle(href: string): Promise<void> {
  // Another link with the same href may have started it meanwhile.
  if (!needsFetch(href)) return;
  inflight.add(href);
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const title = await invoke<string | null>('resolve_link_title', {
      url: href,
    });
    if (title) {
      titles.set(href, { title, fetchedAt: Date.now() });
      failedAt.delete(href);
      saveTitles();
      for (const listener of listeners) listener();
    } else {
      // A title shown from an earlier fetch stays until one succeeds.
      failedAt.set(href, Date.now());
    }
  } catch (err) {
    failedAt.set(href, Date.now());
    console.debug('[link-titles] resolve failed', href, err);
  } finally {
    inflight.delete(href);
  }
}

function loadTitles(): Map<string, CachedTitle> {
  const map = new Map<string, CachedTitle>();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      for (const [href, value] of Object.entries(parsed)) {
        const entry = value as Partial<CachedTitle> | null;
        if (
          typeof entry?.title === 'string' &&
          typeof entry.fetchedAt === 'number'
        ) {
          map.set(href, { title: entry.title, fetchedAt: entry.fetchedAt });
        }
      }
    }
  } catch {
    // Unreadable cache: start empty, titles get fetched again.
  }
  return map;
}

function saveTitles(): void {
  const newest = [...titles.entries()]
    .sort(([, a], [, b]) => b.fetchedAt - a.fetchedAt)
    .slice(0, MAX_ENTRIES);
  if (newest.length < titles.size) {
    titles.clear();
    for (const [href, entry] of newest) titles.set(href, entry);
  }
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(Object.fromEntries(newest)),
    );
  } catch {
    // Storage full or blocked: titles still work for this session.
  }
}
