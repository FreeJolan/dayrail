// ERD §15.15 — outbound links open in the system browser, never in
// the app's own webview.
//
// Desktop: the Rust `open_external` command hands the URL to the OS
// default handler. Navigating the single Tauri webview would replace
// the whole app UI with no way back.
// Web / PWA: a new tab, so the app tab stays where it was.

import i18n from '../i18n';
import { isTauriRuntime } from './versionUpdateContext';

/** Schemes treated as "leave the app". Must match `OUTBOUND_SCHEMES`
 *  in apps/desktop/src-tauri/src/external_links.rs, which refuses
 *  everything else. */
const OUTBOUND_HREF = /^(https?:|mailto:|tel:)/i;

export function isOutboundHref(href: string | undefined): href is string {
  return href != null && OUTBOUND_HREF.test(href.trim());
}

/** Open `url` outside the app. Desktop only; on the web the anchor's
 *  own `target="_blank"` already does the right thing. */
export async function openInSystemBrowser(url: string): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('open_external', { url });
}

/** Click handler shared by every outbound anchor. Stops propagation
 *  so a link inside a clickable surface (e.g. the Markdown display
 *  button that enters edit mode) only opens the link. */
export function handleOutboundClick(
  event: { preventDefault(): void; stopPropagation(): void },
  href: string,
): void {
  event.stopPropagation();
  if (!isTauriRuntime()) return;
  event.preventDefault();
  openInSystemBrowser(href).catch((err: unknown) => {
    console.error('[external-links] open failed', err);
    window.alert(i18n.t('shell:externalLink.openFailed', { href }));
  });
}
