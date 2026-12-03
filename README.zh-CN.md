<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/dayrail-mark-dark.svg">
  <img src="docs/media/dayrail-mark.svg" width="96" alt="DayRail 标志">
</picture>

<h1>DayRail</h1>

<p><strong>以本机存储为主的个人规划工具，给有节奏的日子用。</strong><br>
给每天铺一条舒服的轨道。随时可以下车，明天轨道还在。</p>

<p>
  <a href="https://github.com/FreeJolan/dayrail/releases/latest"><img alt="最新版本" src="https://img.shields.io/github/v/release/FreeJolan/dayrail?style=flat-square&color=a18072"></a>
  <a href="#下载"><img alt="支持平台" src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-5f6b7a?style=flat-square"></a>
  <a href="https://www.npmjs.com/package/dayrail-cli"><img alt="npm 上的 dayrail-cli" src="https://img.shields.io/npm/v/dayrail-cli?style=flat-square&label=dayrail-cli&color=5f6b7a"></a>
  <a href="LICENSE"><img alt="MIT 许可证" src="https://img.shields.io/github/license/FreeJolan/dayrail?style=flat-square&color=5f6b7a"></a>
</p>

<p>
  <a href="#下载">下载</a> ·
  <a href="https://dayrail-web-dusky.vercel.app">网页版</a> ·
  <a href="#配合-ai-agent-使用">AI Agent</a> ·
  <a href="docs/ERD.zh-CN.md">设计文档</a>
</p>

<p><a href="README.md">English</a> · <strong>简体中文</strong></p>

</div>

https://github.com/user-attachments/assets/5e6bc5bc-7374-45e6-8c66-2f87fb524bdf

## 为什么做 DayRail

大多数规划工具像教练：告诉你该做什么，再把没做到的标红。DayRail 更像一条安静铺在日子底下的铁轨。
你先定好一个舒服的节奏，大致在固定的时间做大致固定的事，然后上车出发。换道、减速、跳过都是正常操作，
不算失败。

- **秩序是起点，不是目标。** 挪走或跳过一段安排，是和"完成"同等地位的操作。
- **重复产生节奏，节奏带来自由。** 日模板替你省掉每天"现在该干嘛"的决定。
- **工具应该安静。** 没有连续打卡、徽章和催促。一段时间结束时，只轻轻问一句：完成、以后再说，还是归档？
  然后不再打扰。

## 功能一览

| 功能 | 说明 |
| --- | --- |
| **Today** | 把一天排成一条条时间段（Rail）。一段结束后，打卡条会问你完成得怎么样。 |
| **Cycle** | 一次排好整周。把 Backlog 里的任务拖到某天的某条 Rail 上，整轮编辑可以一键撤销。 |
| **模板与日历** | 用日模板（工作日、周末……）和日历规则决定每一天的安排。改动从你选的日期开始生效，过去的日子保持原样。 |
| **习惯** | 把习惯绑定到 Rail 上，它会自动出现在对应的日子里。可以分阶段跟训练计划走，节奏条显示最近的执行情况。 |
| **任务** | 项目、优先级提示和预期时间窗。大任务可以切分成几次分别完成。删除是软删除，可以恢复。 |
| **复盘** | 按天、周期、月查看节奏，配合每日反思日志。可选的 AI 复盘使用你自己的 OpenAI 兼容服务，回复语言可以单独设置。 |
| **同步与备份** | 数据保存在你的设备上。可选用你自己的 Google Drive 同步，只使用其中隐藏的应用数据目录。随时可以导出快照。 |
| **AI Agent** | 本地 CLI 和 skill 让 Claude Code、Codex、Gemini CLI、OpenCode 读取和修改你的计划，打开的应用会实时更新。 |

在应用里按 <kbd>?</kbd> 查看快捷键。<kbd>g</kbd> 加一个字母可以切换视图：<kbd>g</kbd> <kbd>t</kbd> Today、
<kbd>g</kbd> <kbd>c</kbd> Cycle、<kbd>g</kbd> <kbd>k</kbd> 日历、<kbd>g</kbd> <kbd>r</kbd> 复盘、
<kbd>g</kbd> <kbd>b</kbd> Backlog。

## 下载

在 **[最新版本](https://github.com/FreeJolan/dayrail/releases/latest)** 页面下载对应系统的安装包。

| 系统 | 安装包 |
| --- | --- |
| macOS 11 及以上（Apple 芯片和 Intel） | `.dmg`，已经过 Apple 签名和公证 |
| Windows 10/11（x64） | `-setup.exe` 或 `.msi` |
| Linux（x64） | `.AppImage`、`.deb` 或 `.rpm` |

桌面版启动时会检查更新，之后每 30 分钟检查一次。

也可以直接使用[网页版](https://dayrail-web-dusky.vercel.app)，并安装为 PWA。日常使用更推荐桌面版：
桌面版能保持 Google Drive 连接，网页版大约一小时后可能需要重新授权。AI Agent 的 CLI 也需要桌面版。

界面支持简体中文和 English，默认跟随系统语言，随时可以在 **设置 → 外观** 中切换。

## 配合 AI Agent 使用

DayRail 可以让你正在用的编程 Agent 读取和修改你的计划。

1. 在桌面版中打开 **设置 → 高级**，开启 **Local Agent**。
2. 安装 CLI（需要 Node.js 18 或更高版本）和 Agent skill：

   ```sh
   npm install --global dayrail-cli
   dayrail skills install   # 自动识别 Claude Code、Codex、Gemini CLI 和 OpenCode
   ```

3. 直接让 Agent 帮你"围绕发布排好下周"或者"把作品集改版拆成三次完成"。也可以自己写脚本调用：

   ```sh
   dayrail task create --title "取钥匙" --json
   dayrail task schedule TASK_ID --date 2026-12-04 --rail-id RAIL_ID
   dayrail data export --json > dayrail-context.json
   ```

CLI 只连接你电脑上正在运行的应用，使用本机私有令牌，默认关闭，需要你手动开启。删除任务仍然需要在应用里确认。
完整接口见 [docs/AGENT-CLI.md](docs/AGENT-CLI.md)。

## 你的数据

- **保存在你的设备上。** 不需要注册 DayRail 账号，也没有 DayRail 服务器。
- **可选 Google Drive 同步。** DayRail 只能访问你 Drive 中属于它自己的隐藏应用数据目录，看不到你的其他文件。
  同一个 Google 账号下的设备会自动同步。
- **备份由你掌握。** 随时可以导出 `.dryj` 快照或可读的 JSON，之后再导入。
- **AI 默认关闭。** 如果你填入自己的 API key，请求会从你的设备直接发到你配置的服务。

详见[隐私政策](https://dayrail-web-dusky.vercel.app/privacy.html)。

## 从源码构建

```sh
pnpm install        # 请使用 pnpm 7：lockfile 是 v5.4 格式
pnpm dev            # 网页版，地址 http://localhost:5173
pnpm desktop:dev    # 桌面版（需要 Rust 和 Tauri 依赖）
pnpm test
pnpm typecheck
```

- [开发与发布](docs/DEVELOPMENT.md)（英文）：仓库结构、本地构建、发版流程。
- [Google Drive 同步](docs/GOOGLE-DRIVE-SYNC.md)（英文）：同步机制，以及如何配置自己的 OAuth 客户端。
- [桌面端](apps/desktop/README.md)（英文）：Tauri 外壳、签名和自动更新。

## 文档

- 产品设计文档（ERD）：[简体中文](docs/ERD.zh-CN.md) · [English](docs/ERD.en.md)
- [路线图与当前状态](docs/ROADMAP.md)
- [本地 Agent CLI](docs/AGENT-CLI.md)（英文）和 [DayRail skill](skills/dayrail/SKILL.md)

## 参与贡献

欢迎提交 Issue 和 Pull Request。所有改动，哪怕只是一行修复，都通过 Pull Request 合入。
流程和约定见 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#contributing)。

## 许可证

[MIT](LICENSE)
