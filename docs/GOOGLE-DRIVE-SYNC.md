# Data safety and Google Drive sync

How DayRail stores data, how optional Google Drive sync works, and how to
set up the OAuth client for your own build. Design history lives in ERD
§7.6–§7.10 ([English](ERD.en.md) · [简体中文](ERD.zh-CN.md)).

## Where data lives

All planning data is one Yjs `Y.Doc`, persisted locally to IndexedDB in the
app's webview (`packages/db/src/yjsPersistence.ts`). With sync on, it is also
mirrored to the user's Google Drive `appdata` folder as a `.dryj` snapshot.
On a device without Drive, clearing the app's browser data deletes its
planning data. Layered defenses:

1. **Persistent storage request.** `boot.ts` calls
   `navigator.storage.persist()` so the browser does not evict data under
   pressure. Installed PWAs on HTTPS origins are usually granted this;
   Settings → 关于 shows the live state.
2. **Drive sync (recommended).** Settings → 同步 → connect Google Drive.
3. **Manual snapshot.** Settings → 同步 → 「下载本地快照」 exports a binary
   `.dryj`; Settings → 高级 exports readable JSON. Both import back with
   overwrite semantics.
4. **Drive snapshot history.** Every push also keeps a rolling history of
   the 14 most recent snapshots. Settings → 同步 → 备份历史 can preview one
   against current data or roll back to it (the current state is backed up
   first).
5. **Version rollback.** App deploys are decoupled from data: rolling back a
   web deploy or reinstalling an older desktop build does not touch
   IndexedDB or the Drive snapshot.

Even with sync on, saving a `.dryj` to disk now and then is cheap insurance.

## How sync works

Sync is optional and off by default. Connecting runs a one-time OAuth
consent flow; from then on the device mirrors its data to the hidden
`appdata` folder of the user's own Drive as `dayrail-snapshot.dryj`.

- **Push triggers:** an 8 second debounce after local edits, page hide or
  close, and window blur in the desktop app.
- **Pull triggers:** app start, the window becoming visible, the network
  coming back, and a 5 minute metadata probe while the app is visible.
  「立即同步」 runs both directions.
- **Push firewall:** every push first checks the remote snapshot's
  metadata. If another device has pushed since the last pull, the push
  stops and a pull runs first. If Drive is unreachable, local changes stay
  marked dirty for the next attempt.
- **Merging:** after a pull, DayRail compares both sides against the last
  synced snapshot. Changes in one direction fast-forward, changes to
  different records or fields are combined, and two devices writing
  different values to the same field open a field-level conflict panel so
  you choose. Nothing is silently overwritten.
- **Trust signals:** the connected Google account is pinned, and a
  different account prompts before anything syncs. A sync status banner
  shows how long changes have been waiting, devices publish heartbeats so a
  device can tell whether peers may have newer data, and Settings → 同步 →
  「检查再退出」 confirms everything is uploaded before you leave a device.

**Wire format:** `.dryj` = 4-byte magic + 2-byte container version + JSON
meta header + `Y.encodeStateAsUpdate` binary. The codec is
`packages/db/src/dryj.ts`.

## Privacy boundary

Each user's sync data lives in **their own** Google Drive `appdata`
folder, not the deployer's. The OAuth client ID identifies the app; it is
not a storage destination. DayRail runs no server and holds no user data.
The deployer (whoever owns the Google Cloud project) cannot see file
contents, file names or the email addresses of users who connected. Only
this OAuth client, running on the user's device with that user's consent,
can read that user's `appdata`.

What the deployer **can** see in the Google Cloud console: aggregate API
call counts, quota usage, and an anonymous count of users who authorized
the client.

## Setting up your own OAuth client

DayRail has no shared backend, so every deployment supplies its own OAuth
client.

### Web app (PWA)

1. Google Cloud Console → create or pick a project.
2. Google Auth Platform → set up the consent screen. User type
   **External**. App name "DayRail", support email your own.
3. While the app is in **Testing**, add the Google accounts that will use
   it under **Audience → Test users** (up to 100). Other accounts cannot
   connect.
4. APIs & Services → Library → enable **Google Drive API**.
5. Credentials → create an OAuth client ID of type **Web application**.
   Authorized JavaScript origins: `http://localhost:5173`,
   `http://localhost:4173` and your production URL. No redirect URI is
   needed (the GIS token client uses postMessage).
6. Put the client ID in `apps/web/.env.local`:
   `VITE_GOOGLE_OAUTH_CLIENT_ID=...apps.googleusercontent.com`
7. Run `pnpm dev` or `pnpm build`; the variable is baked in at build time.

On first connect each user sees one consent screen ("DayRail wants to see
and manage its own configuration data in your Google Drive").

### Desktop app

The desktop app uses the authorization-code flow with PKCE and a loopback
redirect, which needs a separate OAuth client of type **Desktop app**. See
[apps/desktop/README.md](../apps/desktop/README.md#drive-oauth-pr-c) for
the `.env` setup and the GitHub Secrets used by release builds.

### Keeping authorization beyond seven days

External projects in **Testing** expire Drive grants, including desktop
refresh tokens, after seven days. For long-term use, complete **Google
Auth Platform → Branding**, then set **Audience → Publishing status** to
**In production**, and reconnect Drive once to get a new grant.

The public web deployment serves bilingual pages without login, which can
be used in Branding (with `dayrail-web-dusky.vercel.app` as an authorized
domain):

- Homepage: `https://dayrail-web-dusky.vercel.app/about.html`
- Privacy policy: `https://dayrail-web-dusky.vercel.app/privacy.html`
- Terms of use (the MIT License): `https://dayrail-web-dusky.vercel.app/terms.html`

These are static files in `apps/web/public/`; keep them aligned with actual
data handling when the app changes. Google classifies `drive.appdata` as
[non-sensitive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth#non-sensitive).
Publishing and brand or scope verification are separate steps; follow any
requirements shown in the console. See Google's
[audience settings](https://support.google.com/cloud/answer/15549945) and
[branding requirements](https://support.google.com/cloud/answer/15549049).

### Steady state

The desktop app silently renews access tokens while its refresh grant is
valid. The web app uses the browser token flow, which may need another
user interaction after its roughly one-hour token expires. Google can still
expire or revoke either grant. Devices signed in to the same Google account
share the same `appdata` folder automatically: no passphrase, recovery code
or pairing step.

**Not planned for now** (see ERD §7.5 and the ROADMAP parking lot):
end-to-end encryption, passphrases and recovery codes, and other backends
such as iCloud, WebDAV or Dropbox.
