# Development and releases

## Requirements

- Node.js 18 or later.
- pnpm 7. The lockfile is format v5.4 and CI installs with pnpm 7; a newer
  pnpm rewrites the lockfile.
- For the desktop app: Rust stable and the
  [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS.

## Dev loop

```bash
pnpm install
pnpm dev                 # web app → http://localhost:5173 (or the next free port)
pnpm desktop:dev         # desktop app, hot-reloading the same Vite frontend
pnpm test                # Vitest, CLI tests and the i18n catalog checks
pnpm typecheck           # tsc --noEmit across packages + cargo check for the desktop shell
pnpm build               # production web bundle → apps/web/dist
pnpm desktop:build       # desktop installers → apps/desktop/src-tauri/target/release/bundle/
```

All commands run from the repo root; `pnpm` filters into the right
workspace package. The first `pnpm desktop:dev` compiles the Rust
dependencies and takes a few minutes.

### Production preview

```bash
pnpm build
cd apps/web && pnpm exec vite preview --port 4173 --host
```

Serves the production bundle at `http://localhost:4173`. It is a separate
origin from `:5173`, so its IndexedDB data is isolated from the dev
database. Use it to check a build without touching dev data.

## Repository layout

```
apps/web            Vite + React 18 + TypeScript + Tailwind UI, sync layer, agent bridge dispatcher
  src/locales       UI string catalogs (en, zh-CN); src/i18n has the runtime and Intl helpers
apps/desktop        Tauri 2 shell: keychain-backed Drive auth, updater, local agent bridge
packages/core       Domain types, Zustand store, materializer, selectors, Y.Doc actions, agent commands
packages/db         Y.Doc schema, .dryj codec, IndexedDB persistence
tools/cli           dayrail-cli, the npm package for local AI agents
tools/build-holidays  Generates the bundled public-holiday data
tools/migrate       One-shot v0.6 → v0.7 JSON-to-Yjs migration script
skills/dayrail      The canonical agent skill shipped with the CLI and the app
docs/               Product design (ERD, bilingual), roadmap, agent CLI notes
```

## Shipping

### Web app

Vercel watches `main` and deploys about one to two minutes after a merge.
Installed PWAs pick up the new bundle through the service worker on the
next open (sometimes after one manual refresh).

- **Verify:** Settings → 关于 → 构建 shows the new git SHA.
- **Roll back:** Vercel dashboard → Deployments → pick the last good one →
  *Promote to Production*. User data is unaffected.

### Desktop app

1. Open a PR that bumps the version in the four desktop version files:
   `apps/desktop/package.json`, `apps/desktop/src-tauri/Cargo.toml`,
   `apps/desktop/src-tauri/Cargo.lock` and
   `apps/desktop/src-tauri/tauri.conf.json`.
2. After the PR merges, tag the merge commit and push the tag, e.g.
   `git tag v0.18.0 && git push origin v0.18.0`.
3. `.github/workflows/release.yml` builds macOS (arm64 and x86_64, signed
   and notarized), Windows and Linux installers, signs the updater bundles
   and creates a **draft** GitHub Release with `latest.json`.
4. Wait for both disk images to be notarized. To retry only that step,
   run the Release workflow on `main` with the draft tag as `dmg_tag`.
   It checks the draft and signatures before replacing the two DMGs.
5. Review the draft and publish it. Installed apps see the update on their
   next check.

Signing keys, Apple credentials and Google client secrets are GitHub
Secrets; see [apps/desktop/README.md](../apps/desktop/README.md).

### Agent CLI

`tools/cli` is published to npm as `dayrail-cli`. Publish only after the
source change has landed through a PR; see
[AGENT-CLI.md](AGENT-CLI.md#npm-distribution).

## Contributing

**Every change lands through a pull request.** `main` is protected; even
one-line fixes from the owner go through a PR.

1. Branch off the latest `main`: `git checkout -b <scope>/<slug>`, for
   example `fix/backlog-boundary`.
2. Commit in the existing style: `<scope> · <one-line description>`, with an
   optional body.
3. Push the branch and open a PR with `gh pr create`. Keep the title under
   70 characters.
4. Wait for checks, merge, then delete the branch.

### Conventions

- **Language.** Source code, comments, logs and commit messages are in
  English.
- **UI copy goes through the catalogs.** User-facing text lives in
  `apps/web/src/locales/{en,zh-CN}/<namespace>.json` and is rendered with
  `useTranslation()` (or `i18n.t()` outside components); add every message
  in both languages. Format dates and numbers with the `Intl` helpers in
  `apps/web/src/i18n/format.ts`, never by concatenation. `pnpm test` fails
  on mismatched keys, invalid ICU syntax, or CJK text left in source; mark
  a deliberate exception with an `i18n-ignore` comment. `packages/core`
  returns codes and values, not UI text. See ERD §9.7.
- **Design docs.** The ERD is bilingual and both versions are
  authoritative: update `docs/ERD.zh-CN.md` and `docs/ERD.en.md` together
  for ERD-level changes. The ERD records decisions as dated history entries
  rather than rewriting them. `docs/ROADMAP.md` is the rewritable
  current-state snapshot.
- **Data compatibility.** DayRail is in a small beta with real user data.
  Data-layer changes must be backward compatible and come with migrations;
  never reinterpret stored data in a lossy way. UX can move faster as long
  as data stays safe.
- **Zustand selectors** subscribe to raw maps. Derive arrays and objects with
  `useMemo`; a selector that returns a fresh object inline re-renders
  forever.
- **Secrets.** Never commit OAuth tokens, API keys or agent credentials.
  Use `.codex/config.example.toml` as a template and keep the real config
  local.

See [AGENTS.md](../AGENTS.md) for the product-judgment and backlog UX rules
that AI contributors follow.
