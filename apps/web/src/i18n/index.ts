// ERD §9.7 — i18n runtime: react-i18next + i18next-icu.
//
// Two device-local preferences live here (same family as the theme
// pref, not synced — §7.2.1):
//   • UI language  · `auto` follows the OS (`navigator.languages`)
//   • AI language  · `ui` follows the resolved UI language (§6.2:
//                    UI and AI output languages are decoupled)
//
// Import this module once before React renders (main.tsx). Strings are
// resolved at render time via `useTranslation()`; non-React modules call
// `i18n.t(...)` at the moment they need the text. Never cache a
// translated string at module scope — the language can change at
// runtime.

import i18next from 'i18next';
import ICU from 'i18next-icu';
import { useSyncExternalStore } from 'react';
import { initReactI18next } from 'react-i18next';
import { NAMESPACES, resources } from '../locales';
import { safeStorageGet, safeStorageSet } from '../lib/safeStorage';

export const APP_LANGUAGES = ['zh-CN', 'en'] as const;
export type AppLanguage = (typeof APP_LANGUAGES)[number];
export type UiLanguagePref = 'auto' | AppLanguage;
export type AiLanguagePref = 'ui' | AppLanguage;

const UI_LANGUAGE_KEY = 'dayrail.uiLanguage';
const AI_LANGUAGE_KEY = 'dayrail.aiLanguage';

function isAppLanguage(v: unknown): v is AppLanguage {
  return v === 'zh-CN' || v === 'en';
}

/** OS language → app language. Any Chinese variant maps to zh-CN;
 *  everything else to English. */
export function detectSystemLanguage(): AppLanguage {
  if (typeof navigator === 'undefined') return 'en';
  const langs =
    navigator.languages && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language];
  for (const raw of langs) {
    const tag = (raw ?? '').toLowerCase();
    if (tag.startsWith('zh')) return 'zh-CN';
    if (tag.startsWith('en')) return 'en';
  }
  return 'en';
}

export function getUiLanguagePref(): UiLanguagePref {
  const raw = safeStorageGet(UI_LANGUAGE_KEY);
  return raw === 'auto' || isAppLanguage(raw) ? raw : 'auto';
}

export function resolveUiLanguage(pref: UiLanguagePref = getUiLanguagePref()): AppLanguage {
  return pref === 'auto' ? detectSystemLanguage() : pref;
}

export function getAiLanguagePref(): AiLanguagePref {
  const raw = safeStorageGet(AI_LANGUAGE_KEY);
  return raw === 'ui' || isAppLanguage(raw) ? raw : 'ui';
}

// ---------- subscription (prefs + resolved language) ----------

const listeners = new Set<() => void>();
let prefVersion = 0;
function emit(): void {
  prefVersion += 1;
  for (const l of listeners) l();
}
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function syncDocumentLang(lang: AppLanguage): void {
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}

void i18next
  .use(ICU)
  .use(initReactI18next)
  .init({
    resources,
    lng: resolveUiLanguage(),
    fallbackLng: 'en',
    supportedLngs: [...APP_LANGUAGES],
    ns: NAMESPACES,
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    returnNull: false,
    initAsync: false,
  });
syncDocumentLang(currentLanguage());

i18next.on('languageChanged', (lng) => {
  syncDocumentLang(isAppLanguage(lng) ? lng : 'en');
  emit();
});

// Follow live OS language changes while the pref is `auto`.
// Guarded: test doubles for `window` may not implement addEventListener.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('languagechange', () => {
    if (getUiLanguagePref() === 'auto') void i18next.changeLanguage(detectSystemLanguage());
  });
}

/** True once a UI language preference has been recorded on this device. */
export function hasUiLanguagePref(): boolean {
  const raw = safeStorageGet(UI_LANGUAGE_KEY);
  return raw === 'auto' || isAppLanguage(raw);
}

/** Called once at boot, before the first render of the app. Installs
 *  that predate the English UI were running in Chinese — their "first
 *  launch" picked zh-CN — so keep it until the user changes it. New
 *  installs record `auto` and follow the OS. */
export function settleInitialUiLanguage(hadLocalData: boolean): void {
  if (hasUiLanguagePref()) return;
  setUiLanguagePref(hadLocalData ? 'zh-CN' : 'auto');
}

export function setUiLanguagePref(pref: UiLanguagePref): void {
  safeStorageSet(UI_LANGUAGE_KEY, pref);
  const next = resolveUiLanguage(pref);
  if (next !== currentLanguage()) void i18next.changeLanguage(next);
  else emit();
}

export function setAiLanguagePref(pref: AiLanguagePref): void {
  safeStorageSet(AI_LANGUAGE_KEY, pref);
  emit();
}

/** Resolved UI language right now. */
export function currentLanguage(): AppLanguage {
  const lng = i18next.resolvedLanguage ?? i18next.language;
  return isAppLanguage(lng) ? lng : 'en';
}

/** BCP 47 tag for `Intl.*` formatting in the current UI language. */
export function intlLocale(lang: AppLanguage = currentLanguage()): string {
  return lang === 'zh-CN' ? 'zh-CN' : 'en-US';
}

/** Locale tag the AI should reply in (passed to `buildSystemPrompt`). */
export function aiOutputLocale(): string {
  const pref = getAiLanguagePref();
  return intlLocale(pref === 'ui' ? currentLanguage() : pref);
}

/** AI output language as an app language (for data keyed 'zh-CN' /
 *  'en', e.g. holiday labels placed into a prompt). */
export function aiDatasetLanguage(): AppLanguage {
  const pref = getAiLanguagePref();
  return pref === 'ui' ? currentLanguage() : pref;
}

// ---------- hooks ----------

function useI18nVersion(): number {
  return useSyncExternalStore(subscribe, () => prefVersion, () => prefVersion);
}

export function useUiLanguagePref(): UiLanguagePref {
  useI18nVersion();
  return getUiLanguagePref();
}

export function useAiLanguagePref(): AiLanguagePref {
  useI18nVersion();
  return getAiLanguagePref();
}

/** Re-renders when the UI language changes; returns the `Intl` locale. */
export function useIntlLocale(): string {
  useI18nVersion();
  return intlLocale();
}

/** Re-renders when either preference changes. */
export function useAiOutputLocale(): string {
  useI18nVersion();
  return aiOutputLocale();
}

export const i18n = i18next;
export default i18next;
