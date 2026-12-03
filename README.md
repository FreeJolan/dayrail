<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/dayrail-mark-dark.svg">
  <img src="docs/media/dayrail-mark.svg" width="96" alt="DayRail logo">
</picture>

<h1>DayRail</h1>

<p><strong>Local-first planning for days that have a rhythm.</strong><br>
Lay down a gentle track for your day. Step off any time. The rail will still be there tomorrow.</p>

<p>
  <a href="https://github.com/FreeJolan/dayrail/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/FreeJolan/dayrail?style=flat-square&color=a18072"></a>
  <a href="#download"><img alt="Platforms" src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-5f6b7a?style=flat-square"></a>
  <a href="https://www.npmjs.com/package/dayrail-cli"><img alt="dayrail-cli on npm" src="https://img.shields.io/npm/v/dayrail-cli?style=flat-square&label=dayrail-cli&color=5f6b7a"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/github/license/FreeJolan/dayrail?style=flat-square&color=5f6b7a"></a>
</p>

<p>
  <a href="#download">Download</a> ·
  <a href="https://dayrail-web-dusky.vercel.app">Web app</a> ·
  <a href="#use-it-with-ai-agents">AI agents</a> ·
  <a href="docs/ERD.en.md">Design doc</a>
</p>

<p><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>

</div>

https://github.com/user-attachments/assets/5e6bc5bc-7374-45e6-8c66-2f87fb524bdf

## Why DayRail

Most planners act like a coach: they tell you what to do and flag everything you missed.
DayRail works more like a railway laid quietly under your day. You set up a comfortable
rhythm once, doing roughly the same things at roughly the same times, then you step on and
go. Changing lanes, slowing down or skipping is a normal action, not a failure.

- **Order is a starting point, not a goal.** Moving or skipping a block is a first-class action.
- **Repetition creates rhythm, and rhythm creates freedom.** Day templates take the daily
  "what now?" decisions off your plate.
- **Tools should be quiet.** No streaks, badges or nagging. When a block ends, you get one gentle
  check-in: done, later, or archive. Then silence.

## What's inside

| Feature | What it does |
| --- | --- |
| **Today** | Your day as a stack of time blocks, called *rails*. When one ends, a check-in strip asks how it went. |
| **Cycle** | Plan the whole week at once. Drag tasks from the Backlog onto a rail, and undo a whole planning session in one click. |
| **Templates & calendar** | Day templates (workday, weekend, ...) and calendar rules decide each date's shape. Changes start on a date you pick, so past days stay as they were. |
| **Habits** | Bind a habit to a rail and it appears on the right days. Phases follow a training plan, and a rhythm strip shows how it is going. |
| **Tasks** | Projects, priority hints and expected windows. Split bigger work into several sessions. Deleting is soft and restorable. |
| **Review** | Day, cycle and month views of your rhythm, plus a reflection journal. An optional AI review uses your own OpenAI-compatible key and replies in the language you pick. |
| **Sync & backup** | Your data lives on your device. Optional Google Drive sync uses a hidden app folder in *your* Drive. Export a snapshot whenever you like. |
| **AI agents** | A local CLI and skill let Claude Code, Codex, Gemini CLI or OpenCode read and update your plan, and the open app updates live. |

Press <kbd>?</kbd> in the app for the shortcut sheet. <kbd>g</kbd> followed by a letter jumps
between views: <kbd>g</kbd> <kbd>t</kbd> Today, <kbd>g</kbd> <kbd>c</kbd> Cycle,
<kbd>g</kbd> <kbd>k</kbd> Calendar, <kbd>g</kbd> <kbd>r</kbd> Review, <kbd>g</kbd> <kbd>b</kbd> Backlog.

## Download

Get the installer for your system from the
**[latest release](https://github.com/FreeJolan/dayrail/releases/latest)**.

| System | Files |
| --- | --- |
| macOS 11+ (Apple Silicon and Intel) | `.dmg`, signed and notarized by Apple |
| Windows 10/11 (x64) | `-setup.exe` or `.msi` |
| Linux (x64) | `.AppImage`, `.deb` or `.rpm` |

The desktop app checks for updates when it starts and every 30 minutes after that.

You can also use the [web app](https://dayrail-web-dusky.vercel.app) and install it as a PWA.
The desktop app is the better choice for daily use: it keeps Google Drive connected, while the
browser may ask you to reconnect after about an hour. The AI agent CLI also needs the desktop app.

The app is available in English and Simplified Chinese. It follows your system language, and you
can switch any time in **Settings → Appearance**.

## Use it with AI agents

DayRail lets the coding agent you already use read and update your plan.

1. In the desktop app, open **Settings → Advanced** and turn on **Local Agent**.
2. Install the CLI (Node.js 18 or later) and the agent skill:

   ```sh
   npm install --global dayrail-cli
   dayrail skills install   # finds Claude Code, Codex, Gemini CLI and OpenCode
   ```

3. Ask your agent things like "plan my next week around the launch" or "split the portfolio
   redesign into three sessions". You can also script it yourself:

   ```sh
   dayrail task create --title "Pick up keys" --json
   dayrail task schedule TASK_ID --date 2026-12-04 --rail-id RAIL_ID
   dayrail data export --json > dayrail-context.json
   ```

The CLI only talks to the app running on your computer, using a private local token, and access
stays off until you enable it. Deleting a task still needs your confirmation in the app.
See [docs/AGENT-CLI.md](docs/AGENT-CLI.md) for the full interface.

## Your data

- **On your device.** There is no DayRail account and no DayRail server.
- **Optional Google Drive sync.** DayRail only gets its own hidden app folder in your Drive and
  cannot see your other files. Devices on the same Google account sync automatically.
- **Backups you control.** Export a `.dryj` snapshot or readable JSON at any time and import it
  back later.
- **AI is off by default.** If you add your own API key, requests go directly from your device to
  the service you chose.

Read the [privacy policy](https://dayrail-web-dusky.vercel.app/privacy.html) for details.

## Build from source

```sh
pnpm install        # use pnpm 7: the lockfile is format v5.4
pnpm dev            # web app at http://localhost:5173
pnpm desktop:dev    # desktop app (needs Rust and the Tauri prerequisites)
pnpm test
pnpm typecheck
```

- [Development and releases](docs/DEVELOPMENT.md): repo layout, local builds, shipping a version.
- [Google Drive sync](docs/GOOGLE-DRIVE-SYNC.md): how sync works and how to set up your own OAuth client.
- [Desktop app](apps/desktop/README.md): Tauri shell, signing and the auto-updater.

## Documentation

- Product design doc (ERD): [English](docs/ERD.en.md) · [简体中文](docs/ERD.zh-CN.md)
- [Roadmap and current status](docs/ROADMAP.md) (Chinese)
- [Local agent CLI](docs/AGENT-CLI.md) and the [DayRail skill](skills/dayrail/SKILL.md)

## Contributing

Issues and pull requests are welcome. Every change, including small fixes, goes through a pull
request. See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#contributing) for the workflow and
conventions.

## License

[MIT](LICENSE)
