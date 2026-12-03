// Google Identity Services token-client wrapper. Pure browser OAuth
// per ERD §7.1 ("no DayRail account backend").
//
// **Token persistence (v0.6.2)**: access tokens are persisted to
// localStorage with their `expiresAt` so reopening within the 1 h
// validity window skips the GIS round-trip entirely. Refresh tokens
// are NOT persisted — implicit flow doesn't issue any (see ERD §7.6
// "Why we don't store a refresh_token"). Access tokens are short-
// lived (≤ 1 h) and scoped to `drive.appdata` only, so persisting
// them is materially equivalent in risk to keeping them in memory
// while the page is open.
//
// **FedCM (v0.6.2)**: `use_fedcm_for_prompt: true` on initTokenClient
// makes GIS prefer browser-native UI for silent refresh over the
// legacy iframe + 3p-cookie path Chrome's 3p-cookie phase-out has
// been breaking. Chrome 117+ thus regains silent post-1 h refresh;
// Safari / Firefox don't ship FedCM yet and still fall back to
// popup → blocked at boot → caller surfaces the offline / Reconnect
// branch.
//
// The GIS script (`https://accounts.google.com/gsi/client`) is loaded
// by lazily on first call.
//
// **Desktop (v0.9 · ERD §15.3)**: when running inside Tauri, the GIS
// path is bypassed entirely — we delegate to Rust commands that run
// the authorization-code flow and stash a refresh token in the OS
// keychain. The frontend cache + localStorage hint logic stays the
// same so the boot gate / 401 retry paths don't fork.

import i18n from '../../i18n';
import { isTauriRuntime } from '../versionUpdateContext';

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const NEAR_EXPIRY_MS = 5 * 60 * 1000; // refresh when < 5 min remains

const KEY_CONNECTED = 'dayrail.sync.driveConnected';
const KEY_CACHED_TOKEN = 'dayrail.sync.cachedAccessToken';

type GisTokenResponse = {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
};

type GisErrorResponse = {
  type?: string; // 'popup_failed_to_open' | 'popup_closed' | 'unknown'
  message?: string;
};

type TokenClientCallback = (resp: GisTokenResponse) => void;
type TokenClientErrorCallback = (resp: GisErrorResponse) => void;

interface TokenClient {
  callback: TokenClientCallback;
  error_callback?: TokenClientErrorCallback;
  requestAccessToken: (overrides?: { prompt?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (opts: {
            client_id: string;
            scope: string;
            prompt?: string;
            callback: TokenClientCallback;
            error_callback?: TokenClientErrorCallback;
            /** v0.6.2 · prefer FedCM over the legacy iframe path. */
            use_fedcm_for_prompt?: boolean;
          }) => TokenClient;
          revoke: (token: string, done: () => void) => void;
        };
      };
    };
  }
}

interface CachedToken {
  token: string;
  expiresAt: number; // epoch ms
}

let scriptPromise: Promise<void> | null = null;
let tokenClient: TokenClient | null = null;
let cachedToken: CachedToken | null = null;
/** Set on first ensureAccessToken / first cache hydrate after page
 *  load so we don't read localStorage on every call. */
let storageHydrated = false;

function readPersistedToken(): CachedToken | null {
  if (typeof window === 'undefined') return null;
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(KEY_CACHED_TOKEN);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CachedToken>;
    if (
      typeof parsed.token === 'string' &&
      typeof parsed.expiresAt === 'number' &&
      Number.isFinite(parsed.expiresAt)
    ) {
      return { token: parsed.token, expiresAt: parsed.expiresAt };
    }
  } catch {
    // corrupted entry — drop it.
  }
  return null;
}

function writePersistedToken(t: CachedToken): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(KEY_CACHED_TOKEN, JSON.stringify(t));
  } catch {
    // private browsing / quota — non-fatal; degrade to memory-only.
  }
}

function clearPersistedToken(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(KEY_CACHED_TOKEN);
  } catch {
    /* swallow */
  }
}

function hydrateFromStorageOnce(): void {
  if (storageHydrated) return;
  storageHydrated = true;
  if (cachedToken) return;
  const persisted = readPersistedToken();
  if (!persisted) return;
  // Guard against expired entries left over from a previous session.
  if (persisted.expiresAt - Date.now() <= NEAR_EXPIRY_MS) {
    clearPersistedToken();
    return;
  }
  cachedToken = persisted;
}

// ============ Desktop (Tauri) path ============
//
// Mirrors the four exported functions below but routes through the
// `drive_*` Tauri commands defined in `apps/desktop/src-tauri/src/
// drive_auth.rs`. Tauri's IPC import is gated behind `isTauriRuntime()`
// so the PWA bundle never loads the bridge code.

interface DesktopAccessTokenInfo {
  access_token: string;
  expires_at: number; // epoch ms — Rust's chrono::Utc → i64
}

async function tauriInvoke<T>(cmd: string): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd);
}

function applyDesktopTokenInfo(info: DesktopAccessTokenInfo): CachedToken {
  const fresh: CachedToken = {
    token: info.access_token,
    expiresAt: info.expires_at,
  };
  cachedToken = fresh;
  writePersistedToken(fresh);
  return fresh;
}

async function desktopConnectDrive(): Promise<void> {
  const info = await tauriInvoke<DesktopAccessTokenInfo>('drive_connect');
  applyDesktopTokenInfo(info);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(KEY_CONNECTED, '1');
    } catch {
      /* private browsing — non-fatal */
    }
  }
}

async function desktopDisconnectDrive(): Promise<void> {
  cachedToken = null;
  clearPersistedToken();
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(KEY_CONNECTED);
    } catch {
      /* swallow */
    }
  }
  // Best-effort. The Rust side ignores "no entry" so this is idempotent.
  try {
    await tauriInvoke<void>('drive_disconnect');
  } catch {
    /* keychain transient — frontend state is already cleared */
  }
}

async function desktopEnsureAccessToken(): Promise<string> {
  if (!isDriveConnected()) {
    throw new Error('NOT_CONNECTED');
  }
  hydrateFromStorageOnce();
  if (cachedToken && cachedToken.expiresAt - Date.now() > NEAR_EXPIRY_MS) {
    return cachedToken.token;
  }
  try {
    const info = await tauriInvoke<DesktopAccessTokenInfo>('drive_get_token');
    return applyDesktopTokenInfo(info).token;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Rust marks only missing credentials and invalid_grant as terminal.
    // Keep the connection through network / service / storage failures so
    // the next sync can retry silently without another consent flow.
    if (!msg.startsWith('NEEDS_RECONNECT:')) {
      throw new Error(msg);
    }
    cachedToken = null;
    clearPersistedToken();
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(KEY_CONNECTED);
      } catch {
        /* swallow */
      }
    }
    // The `NEEDS_RECONNECT · ` prefix is a machine-readable contract
    // (BootGate strips it); only the text after it is UI copy.
    throw new Error(`NEEDS_RECONNECT · ${i18n.t('sync:auth.reauthNeeded')}`);
  }
}

function getClientId(): string {
  const id = import.meta.env.VITE_GOOGLE_OAUTH_CLIENT_ID;
  if (!id || typeof id !== 'string' || id.length === 0) {
    throw new Error(i18n.t('sync:auth.clientIdMissing'));
  }
  return id;
}

/** Lazily load the GIS script. Idempotent. */
function loadScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector(
      `script[src="${GIS_SCRIPT_URL}"]`,
    ) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => reject(new Error('GIS script failed to load')),
        { once: true },
      );
      return;
    }
    const s = document.createElement('script');
    s.src = GIS_SCRIPT_URL;
    s.async = true;
    s.defer = true;
    s.addEventListener('load', () => resolve(), { once: true });
    s.addEventListener(
      'error',
      () => reject(new Error('GIS script failed to load')),
      { once: true },
    );
    document.head.appendChild(s);
  });
  return scriptPromise;
}

async function ensureTokenClient(): Promise<TokenClient> {
  await loadScript();
  if (tokenClient) return tokenClient;
  const oauth2 = window.google?.accounts.oauth2;
  if (!oauth2) throw new Error('GIS oauth2 namespace unavailable');
  tokenClient = oauth2.initTokenClient({
    client_id: getClientId(),
    scope: SCOPE,
    // FedCM (v0.6.2): prefer browser-native silent UI over the
    // legacy iframe + 3p-cookie path Chrome's 3p-cookie phase-out has
    // been breaking. On Chrome 117+ this restores silent post-1 h
    // refresh. Browsers without FedCM ignore the flag and fall back
    // to the legacy path (which then degrades to popup → blocked at
    // boot → NEEDS_RECONNECT). See ERD §7.6 cold-start coverage
    // table for the per-browser matrix.
    use_fedcm_for_prompt: true,
    callback: () => {
      /* per-request callback set inline below */
    },
  });
  return tokenClient;
}

/** Serialize GIS token requests. The GIS token client is a singleton
 *  whose `callback` / `error_callback` get reassigned per request
 *  (`requestTokenInner` below). Two CONCURRENT calls would clobber
 *  each other's callbacks: the second assignment replaces the first
 *  request's settle closures, so the first Promise never settles —
 *  and everything awaiting it upstream (ensureAccessToken →
 *  authedFetch → runPush's inFlightPush) hangs for the rest of the
 *  session. Concurrency is real: BootGate's boot probe, the +1.5s
 *  recovery push, and the 5-min periodic probe can all trigger a
 *  silent refresh in the same window. The chain guarantees at most
 *  one outstanding GIS request at a time; rejections don't poison
 *  the queue. */
let tokenRequestChain: Promise<void> = Promise.resolve();

function requestToken(prompt: '' | 'consent'): Promise<CachedToken> {
  const run = tokenRequestChain.then(() => {
    // A queued silent request usually finds the token it was waiting
    // for already refreshed by the request ahead of it — return the
    // cache instead of burning another GIS round-trip (which could
    // surface a popup).
    if (
      prompt === '' &&
      cachedToken &&
      cachedToken.expiresAt - Date.now() > NEAR_EXPIRY_MS
    ) {
      return Promise.resolve(cachedToken);
    }
    return requestTokenInner(prompt);
  });
  tokenRequestChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function requestTokenInner(prompt: '' | 'consent'): Promise<CachedToken> {
  return new Promise<CachedToken>((resolve, reject) => {
    void ensureTokenClient().then((client) => {
      let settled = false;
      const settleReject = (err: Error) => {
        if (settled) return;
        settled = true;
        reject(err);
      };
      const settleResolve = (v: CachedToken) => {
        if (settled) return;
        settled = true;
        resolve(v);
      };
      client.callback = (resp) => {
        if (resp.error) {
          const detail = `${resp.error}${resp.error_description ? ' · ' + resp.error_description : ''}`;
          settleReject(new Error(i18n.t('sync:auth.failed', { detail })));
          return;
        }
        if (!resp.access_token || !resp.expires_in) {
          settleReject(new Error(i18n.t('sync:auth.tokenIncomplete')));
          return;
        }
        const fresh: CachedToken = {
          token: resp.access_token,
          expiresAt: Date.now() + resp.expires_in * 1000,
        };
        cachedToken = fresh;
        writePersistedToken(fresh);
        settleResolve(fresh);
      };
      client.error_callback = (err) => {
        // Fired when the popup itself fails. Three real-world
        // sub-cases:
        //   1. user closed the consent popup → 'popup_closed'
        //   2. silent refresh fell back to popup at boot, where no
        //      user gesture is active → browser blocks → fires
        //      'popup_failed_to_open'. Common after Chrome's
        //      third-party-cookie phase-out broke GIS's iframe
        //      silent path. The fix is NOT "allow popups" — the
        //      block is for unactivated popups, not for popups in
        //      general — but to retry from a user gesture (the
        //      `重新连接` button in the offline branch).
        //   3. anything else GIS gives us
        // The first two need a Reconnect prompt, not a Retry. The
        // `NEEDS_RECONNECT · ` prefix is a contract with the offline
        // branch in BootGate to flip its UI accordingly.
        const friendly =
          err.type === 'popup_closed'
            ? `NEEDS_RECONNECT · ${i18n.t('sync:auth.popupClosed')}`
            : err.type === 'popup_failed_to_open'
              ? `NEEDS_RECONNECT · ${i18n.t('sync:auth.popupBlocked')}`
              : i18n.t('sync:auth.incomplete', {
                  detail: `${err.type ?? 'unknown'}${err.message ? ' · ' + err.message : ''}`,
                });
        settleReject(new Error(friendly));
      };
      try {
        client.requestAccessToken({ prompt });
      } catch (err) {
        settleReject(err as Error);
      }
    }, reject);
  });
}

/** Run the full consent flow once (popup). Marks the device as
 *  connected on success so subsequent boots can attempt silent
 *  refresh without a prior user interaction. */
export async function connectDrive(): Promise<void> {
  if (isTauriRuntime()) {
    return desktopConnectDrive();
  }
  await requestToken('consent');
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(KEY_CONNECTED, '1');
    } catch {
      /* private browsing — non-fatal */
    }
  }
}

/** Drop the in-memory token + the persisted token + the "connected"
 *  flag. Best-effort revocation against Google so the user's
 *  account-permissions page reflects the disconnect. */
export async function disconnectDrive(): Promise<void> {
  if (isTauriRuntime()) {
    return desktopDisconnectDrive();
  }
  const had = cachedToken;
  cachedToken = null;
  clearPersistedToken();
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(KEY_CONNECTED);
    } catch {
      /* swallow */
    }
  }
  if (!had) return;
  try {
    await loadScript();
  } catch {
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      window.google?.accounts.oauth2.revoke(had.token, () => resolve());
    } catch {
      resolve();
    }
  });
}

/** Has the user finished a consent flow on this device? Doesn't
 *  guarantee the token is still valid — only that we should *try* a
 *  silent refresh on boot. */
export function isDriveConnected(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(KEY_CONNECTED) === '1';
  } catch {
    return false;
  }
}

/** The everyday entry-point. Returns a fresh, non-expired access
 *  token, performing a silent refresh when needed. Throws if the
 *  device hasn't connected yet, or if the silent refresh fails (e.g.
 *  user signed out of Google in this browser, or revoked DayRail
 *  from Google's account-permissions page) — caller should treat
 *  that as the boot-gate "offline" branch.
 *
 *  v0.6.2: on first call after page load, hydrates `cachedToken`
 *  from localStorage so a cold start within the previous token's 1 h
 *  validity skips the GIS round-trip entirely. */
export async function ensureAccessToken(): Promise<string> {
  if (isTauriRuntime()) {
    return desktopEnsureAccessToken();
  }
  if (!isDriveConnected()) {
    throw new Error('NOT_CONNECTED');
  }
  hydrateFromStorageOnce();
  if (cachedToken && cachedToken.expiresAt - Date.now() > NEAR_EXPIRY_MS) {
    return cachedToken.token;
  }
  const fresh = await requestToken('');
  return fresh.token;
}

/** Drop the cached token without disconnecting. Use after a 401 to
 *  force the next call to silent-refresh. Also clears the persisted
 *  copy so a stale token doesn't get re-hydrated next page load. */
export function invalidateCachedToken(): void {
  cachedToken = null;
  clearPersistedToken();
}
