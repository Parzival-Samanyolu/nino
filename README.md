<p align="center"><img src="docs/brand/icon-1024.png" width="140" alt="Nino, a young woman with loose dark hair, drawn in black and white"></p>

# Nino

**An open-source coding agent that speaks Azerbaijani, Turkish and Russian.** It works with any model, including your own Synapse server or a local one, in a desktop app and in the terminal.

![The Nino desktop app: a prompt, the reply streaming, and an edit shown as a diff](docs/media/nino-desktop.gif)

Nino grew out of [Xarı](https://github.com/Parzival-Samanyolu/xari-bulbul). It is its own app and installs beside it. On first open it offers to copy your Xarı chats, projects, settings and memory; Xarı itself is never changed.

## Why Nino

- **Your language, everywhere.** The desktop app and the terminal CLI both speak English, Azerbaijani, Turkish and Russian.
- **Any model.** OpenRouter, Ollama Cloud, Google AI Studio (Gemini), Anthropic, OpenAI, Mistral, xAI, Groq, Cerebras, NVIDIA, Z.ai, Samanyolu AI Synapse, or any OpenAI-compatible API (local Ollama, LM Studio, vLLM). With a ChatGPT Plus or Pro plan, use **Continue with ChatGPT** instead of an API key. Switch models mid-chat with ⌘/Ctrl+K.
- **Plans you already pay for.** Connect a Gemini plan and its models join the model list, in any chat. Google's own Antigravity runs them on your computer. Your own Claude Code opens in Nino's terminal. Nino never sees either sign-in.
- **Projects.** A project keeps its instructions, files, memory and chats together. Its code folder is one setting, and chats work without a project too.
- **Nino or Ali.** Choose who answers you in **Settings › Appearance**. The logo changes with them where your system allows it: the Dock while the app is open, and its window on Windows and Linux.
- **You stay in control.** Four permission modes (Ask, Auto-edit, Plan, Full auto). Destructive commands such as `rm` or `git reset --hard` always ask, even in Full auto. You can **undo a turn's changes** in one step.
- **Desktop and terminal share everything.** The same chats, settings, memory and usage. Start in one, continue in the other.
- **Runs in CI.** A [GitHub Action](docs/github-action/README.md) reviews pull requests or fixes tests with the same agent.
- **Your data stays yours.** Chats, files and keys are kept on your computer. What you send goes to the model you pick and the tools you connect. Anonymous usage counts and error reports are on at first, never with your prompts, code or file names. Turn them off during setup or in **Settings › System**.
- **Open source, MIT.** The engine is small, readable TypeScript with no agent framework and no AI SDK. Built to be owned and extended.

## Get it

### Desktop (macOS, Windows, Linux)

Nino is in **alpha**: an early version, where things may still break or change. Download the newest one from [Releases](https://github.com/Parzival-Samanyolu/nino/releases):

| System | File |
|---|---|
| macOS (Apple silicon and Intel) | `.dmg` |
| Windows (x64) | `.exe` |
| Linux (x64, any distro) | `.AppImage`: `chmod +x Nino-*.AppImage` and run it |

Arch Linux users can build a package from the [`PKGBUILD`](packaging/arch). The app updates itself from GitHub Releases. On a Mac that starts with 0.0.4-alpha: older ones open the download, and the app has to be in your Applications folder.

The apps aren't signed by Apple or Microsoft yet, so each system asks the first time:

- **macOS:** open Nino once, close the warning, then go to **System Settings › Privacy & Security** and choose **Open Anyway**. On macOS 14 and older you can also right-click the app and choose **Open**.
- **Windows:** in the SmartScreen window, click **More info**, then **Run anyway**.

### Terminal (CLI)

![The nino CLI asking to approve an edit](docs/media/nino-cli.gif)

From source (Node 22+ and pnpm 10):

```bash
pnpm install && pnpm build:cli
node apps/cli/dist/nino.mjs                              # interactive chat in this folder
node apps/cli/dist/nino.mjs -p "summarize this repo"     # one answer, then exit
git diff | node apps/cli/dist/nino.mjs -p "review this" --mode plan
```

On a Linux server, one command installs Node 22, builds `nino`, adds swap if the machine is small, and asks for an API key:

```bash
curl -fsSL https://raw.githubusercontent.com/Parzival-Samanyolu/nino/main/apps/cli/install.sh | sudo bash
```

Run it again to update. Options, flags, keys and shortcuts are in [apps/cli](apps/cli/README.md).

The CLI's Markdown, code and diff display uses components from [Gemini CLI](https://github.com/google-gemini/gemini-cli) (Apache-2.0). See [apps/cli/THIRD_PARTY_NOTICES.md](apps/cli/THIRD_PARTY_NOTICES.md).

## Features

<details>
<summary><b>The agent</b></summary>

- **Claude Code-style loop:** tools for read, edit (exact-match replace), write, list, glob, grep, shell, web search, web fetch, a todo list, and pictures, speech and video. A diff for every edit, live streaming, Stop / Esc, resumable chats.
- **Model switching:** ⌘/Ctrl+K, even mid-conversation. Opens on free models only by default; favorites and recents on top; sort by newest, name, context or price. The default model is `openrouter/free`.
- **Subagents:** wide searches and independent jobs go to Ali, who starts each one as a subagent with a fresh context, in parallel. Only their reports come back. Set their model, how many run at once, and whether they may edit.
- **Memory:** `remember` / `forget` tools keep facts across chats. Review or delete them in **Settings › Agent › Memory**.
- **Context compaction:** long chats are summarized when the window fills. `AGENTS.md`, `HARNESS.md` and `CLAUDE.md` project instructions load automatically.
- **Projects:** each has a name, a description, instructions, files, its own memory and its chats, on a page of its own. The code folder is optional. Folders you had open in Xarı became projects by themselves, with every chat.
- **Several chats at once:** background chats keep working, and you get a notification when one finishes. Quiet hours hold notifications back until they end.
- **Tasks:** one page for what needs you, what is being worked on and what is done, in every project.
- **Quick replies:** when a reply ends in a short question, its answers show as buttons. A tap sends the words; it never approves a tool.
- **Always there:** the main chat, first in the bar on the left, belongs to no project and never ends. Ask it anything; longer work goes to a chat of its own and reports back. You can write in any chat while it works and get an answer right away. If a model hits its limit you can go on with another, and what you write offline goes out once you're back. With the window closed, Nino stays in the menu bar or tray (off at first on Linux; **Settings › System**).
- **Quick entry:** ⌥⇧Space (Alt+Shift+Space) opens a small box over any app. The main chat answers right in it, or it starts a chat in a project. Change it or turn it off in **Settings › System**.
- **Undo:** put back the files a turn changed, from the chat, with `/undo`, a shortcut or the changes panel.
- **Stats:** streaks, a calendar of your year, when you work, badges, model by model and fun facts, in **Settings › Usage** or `/stats` in the terminal.
</details>

<details>
<summary><b>Gemini plan and Claude Code</b></summary>

These run the makers' own programs, unchanged, on your computer.

- **Gemini plan:** install [Google Antigravity's command](https://antigravity.google/docs/getting-started?tab=cli), then press **Connect** in **Settings › Models › Plans and accounts** and sign in on Google's own page. Its models are then in the model list (⌘/Ctrl+K) like any other: pick one in any chat, and switch to another model and back mid-chat. Nino starts `agy acp` and speaks the open [Agent Client Protocol](https://agentclientprotocol.com) with it; your permission mode, approvals and undo work as usual. Antigravity does the work, so group chats, helpers and chat titles use another model of yours. **Settings › Usage** shows the tokens it reports for each turn and what they would cost on the API.
- **Runs Claude Code:** **Settings › Models › Plans and accounts** opens your own [Claude Code](https://code.claude.com/docs/en/setup) in Nino's terminal, in the project's folder. Its sign-in and its approvals apply there, not Nino's, and Nino doesn't read it. Nino isn't made or endorsed by Anthropic.
- **API keys** for Gemini and Claude work as before, in every kind of chat.
</details>

<details>
<summary><b>Pictures, speech and video</b></summary>

- **Agent tools:** `generate_image`, `edit_image`, `generate_speech` and `generate_video` make pictures, change existing ones, turn text into a voiceover and make short clips. Files are saved in the project's `media/` folder (Settings › Tools › Media), shown inline in the chat, and removed again by **undo**.
- **Your keys, no new accounts:** OpenAI (gpt-image-1, TTS voices, Sora), Google AI Studio (Imagen, Gemini image and speech, Veo) and OpenRouter (image models). Automatic picks the first provider with a key; choose a model per kind in **Settings › Tools › Media**.
- **Costs stay visible:** every picture, voiceover and clip is counted in usage and budgets, from the provider's reported cost or list prices.
- **Approval:** pictures and speech ask first, like other tools, unless the mode is Full auto. **Videos ask every time, in every mode**, and AFK mode skips them. Subagents can't make media.
- **Media:** make, edit, voice and animate things by hand on the desktop, with a gallery. Send a picture to the chat or copy it into the project.
- **Seeing images:** models that take images already see your attachments and browser screenshots; they also see pictures they made, so they can check them.
</details>

<details>
<summary><b>Permissions and safety</b></summary>

- **Modes:** Ask / Auto-edit / Plan (read-only) / Full auto. Add allow and deny rules like `bash(npm test*)` or `edit_file(src/**)`. Writes outside the project folder always ask.
- **Destructive commands always ask:** `rm`, `git reset --hard`, force pushes and similar need approval even in Full auto, and are allowed once only.
- **Finish check:** before a turn ends, the agent checks for unfinished checklist steps and failed tool calls and must report anything it skipped.
- **Keys** are stored in the OS keychain (macOS Keychain, libsecret on Linux) or encrypted with your Windows account (DPAPI).
</details>

<details>
<summary><b>Usage and cost tracking</b></summary>

- Live in the status bar: prompt, completion and cached tokens, requests, and cost per chat and per day.
- A context-window meter, a per-model breakdown, CSV export, and per-chat or daily budgets (warn or stop).
- ChatGPT plan usage is shown at API prices. Synapse shows your plan and this week's allowance.
</details>

<details>
<summary><b>Web search</b></summary>

- **No key needed:** DuckDuckGo first, then Brave's free search when DuckDuckGo is busy. Unrelated results are rejected.
- **Free keys (optional):** Brave (2,000 searches a month) or Tavily (1,000 a month), used first in automatic mode. Add one in **Settings › Tools › Web search** or set `BRAVE_API_KEY` / `TAVILY_API_KEY`. Your own SearXNG also works.
- Searches can be limited to sites and to recent results. `web_fetch` returns a page as Markdown, in parts for long pages.
</details>

<details>
<summary><b>MCP servers, skills and extensions</b></summary>

- **MCP:** connect local (command) or remote (URL) servers in **Settings › Tools › MCP servers**. Their tools follow your permission rules as `mcp__<server>__<tool>`. GitHub's hosted server is one click: **Add GitHub**, then paste a token.
- **Skills and plugins:** a catalog with GitHub search, token estimates, on/off switches and a `/` command per skill.
- **Extensions:** your own tools (`.mjs`) and slash commands (`.md`), and any OpenAI-compatible provider. See [Extending Nino](#extending-nino).
</details>

<details>
<summary><b>Bots and messaging</b></summary>

- **Bots:** characters with their own model, instructions, picture and memory, under **Bots** at the left edge. Group chats put several bots in one room.
- **WhatsApp and iMessage:** a bot can answer you there (iMessage on macOS only).
</details>

<details>
<summary><b>Automations (mail, notes, review inbox)</b></summary>

Instructions that run by themselves, on a timer or when new email arrives, each in a new chat. 

- **Mail:** connected in **Settings › Tools › Email**, for every chat and not only automations. Gmail, Outlook or your own domain (IMAP/SMTP with an app password, kept in the OS keychain). You see an email in the chat before it is sent. Tools: `mail_search`, `mail_read`, `mail_draft`.
- **Notes:** an Obsidian vault, Apple Notes (macOS) or Notion, read with `notes_search` and `notes_read`. Nothing is ever changed.
- **Inbox:** every run is listed with its summary. Emails the agent wrote wait there to send, edit or skip.
- **Sending, per automation:** wait for your review (the default), or send automatically within per-run and per-day limits. Nothing goes to the blocklist.
- **Disclose AI:** a button on drafts adds a disclosure line; the default is per automation and the text is editable.
- **Chained actions:** when a run ends, notify you on the desktop, WhatsApp or iMessage, and start another automation.
- **Morning brief:** off until you turn it on, with one press in the main chat. A short message there each day, at the time you choose, on what needs you, what got done and new mail. It only reads. It uses the model you chose, so it counts toward that model's cost or limits.
- **Templates:** customer follow-ups, replies to new customer emails, birthday greetings, a morning inbox digest.
</details>

<details>
<summary><b>Settings</b></summary>

Nine groups with a search box: Models, Agent, Permissions, Tools, Automations, Bots, Usage, Appearance and System. Themes are Light, Dark, Black (for OLED screens) and High contrast, or match the computer. One switch in Appearance turns every animation off; the system's reduced-motion setting does too. Settings can be exported and imported for your team.
</details>

## Quick start (from source)

Requires Node 22+ and pnpm 10.

```bash
pnpm install
pnpm dev          # launches the desktop app with hot reload
```

1. Open **Settings › Models › API keys** and paste an [OpenRouter](https://openrouter.ai/keys), [Ollama Cloud](https://ollama.com/settings/keys) or [Google AI Studio](https://aistudio.google.com/apikey) key. It is tested as soon as you save it.
2. Start asking, or make a project first and give it a code folder.

| Shortcut | Action |
|---|---|
| ⌘/Ctrl+K | Model switcher |
| ⌘/Ctrl+N | New chat |
| ⌘/Ctrl+, | Settings |
| Shift+Tab | Cycle permission mode |
| Esc | Stop the agent |
| `/` | Slash commands (`/compact`, `/clear`, `/model`, `/mode`, `/undo`, plus yours) |

To keep a development profile separate from your real one:

```bash
HARNESS_DATA_DIR=/tmp/harness-dev pnpm dev
```

## Extending Nino

Extensions live in `~/.harness/` (yours, applied to every project) or `<project>/.harness/` (per project):

```
.harness/
├─ tools/       *.mjs  → new tools the model can call
└─ commands/    *.md   → slash commands (/name), with $ARGUMENTS substitution
```

See [`examples/extensions`](examples/extensions) for a working tool and two commands. Reload them from **Settings › Tools › Extensions**.

Project *tool code* only loads if you enable it in settings, because opening a cloned repo shouldn't run its code. Project commands, which are plain markdown, always load.

To add a provider, go to **Settings › Models › Custom endpoints**, choose **Add endpoint** and enter any OpenAI-compatible base URL, such as:
- local Ollama: `http://localhost:11434/v1`
- LM Studio
- DeepSeek
- vLLM

## Project layout

```
packages/core/          the engine: no UI, fully tested
  src/providers/        OpenAI-compatible streaming adapter, SSE parser, model registry
  src/loop/agent.ts     the agent loop (events, permissions, tool execution, compaction)
  src/tools/            one file per built-in tool
  src/permissions/      modes + allow/deny rule matching
  src/usage/            token/request/cost tracking, budgets and stats (streaks, habits, fun facts)
  src/sessions/         chat persistence
  src/context/          system prompt, project instructions, compaction
  src/extensions/       user tools and slash commands
  src/mcp/              MCP client: connects servers, adapts their tools
  src/acp/              chats run by another program over the Agent Client Protocol
  src/memory/           facts saved across chats
  src/media/            pictures, picture edits, speech and video (OpenAI, Google AI Studio, OpenRouter)
  src/settings/         the settings schema (zod) with defaults
apps/desktop/           Electron app
apps/cli/               the `nino` terminal app: host, arguments, Ink UI (src/ui), non-interactive mode, install.sh
bench/                  model benchmark: tasks, runner, published results
```

To add a built-in tool, create one file in `packages/core/src/tools/` using `defineTool(...)` and register it in `tools/index.ts`.

## Tests

```bash
pnpm test         # vitest: engine (mock provider, prompt snapshots, headless runs)
pnpm typecheck
```

## Model benchmark

[`bench/`](bench) runs agent tasks (coding, tool use, GitHub MCP) through the real engine and checks the results. See [the latest results](bench/README.md#latest-results), also published as the Hugging Face dataset [Parizival/xari-bulbul-bench](https://huggingface.co/datasets/Parizival/xari-bulbul-bench). Run `pnpm bench` to benchmark your own favorite models.

## Building installers and releasing

```bash
pnpm dist         # builds installers for the current OS into apps/desktop/release/
```

Pushing a tag that matches the version in `apps/desktop/package.json`, like `v0.1.0`, runs `.github/workflows/release.yml`. A tag with a dash, like `v0.0.2-alpha`, becomes a pre-release: alpha users get the next alpha, and later the finished version. It builds on macOS, Windows and Linux and publishes these files to a GitHub Release, which installed apps check for updates:
- macOS: `.dmg` (plus the `.zip` the updater installs from)
- Windows: `.exe`
- Linux: `.AppImage`
- the `latest*.yml` files the updater reads

On Arch Linux, the `PKGBUILD` in [`packaging/arch`](packaging/arch) repackages the AppImage.

Mac builds are signed with the certificate in the `MAC_CERT_P12` and `MAC_CERT_PASSWORD` secrets (a self-signed one with "Self-Signed" in its name). It lets the Mac app install its own updates, as long as every release uses the same one: keep a copy. Without the secrets the Mac app can only open the download. None of this is Apple's or Microsoft's signing, so people still see the first-time warnings described in [Get it](#get-it).

## Roadmap

**First priority: finish a coding task from one request.** Give Nino a bug report and it should find the relevant code, reproduce the failure, make the fix and run the project's checks without needing a “keep going” prompt. If a check fails, it should investigate rather than hand the failure back. It should still stop for required approvals, a decision only the user can make, or a blocker it can explain.

The same goal applies beyond bug fixes:

- **Finish a feature request.** Implement the change, run the app or command, and exercise the requested behavior. Report what happened; if the behavior couldn't be checked, say why.
- **Get a broken project running locally.** Reproduce the build failure with the project's documented command, fix the cause, then launch the project and check that it responds.
- **Resume an interrupted task.** When a chat resumes, check the current files against the last verified step. Recheck anything that changed and continue without asking the user to restate the task.

Measure each workflow on real projects: did the result pass an independent check, and how many times did the user have to prompt Nino to continue?

After that, in proposed priority order:

1. **Install a verified desktop build.** Sign Windows installers and notarize macOS releases so users can verify the publisher before opening Nino.
2. **Keep shell commands inside the workspace.** Add an opt-in sandbox for desktop and CLI. A command should be able to run project tests without gaining write access to unrelated folders.
3. **Connect remote MCP tools without pasting tokens.** For servers that support OAuth, sign in through the browser and disconnect the account from MCP settings.
4. **Run project checks after edits.** Start hooks with one concrete case: run a project’s formatter after Nino edits a file, under the same shell permissions as a command requested in chat.
5. **Work while you're away.** Add an AFK mode that never waits for an answer: no approval prompts, not even for destructive commands or writes outside the folder, and no questions to the user. Deny rules still apply. It should ship with the sandbox, so unattended runs stay inside the workspace, and it should report the assumptions it made. Turning it on should be deliberately hard: it is off by default, it is never in the Shift+Tab cycle or the mode picker, and it can't be set from a bot, gateway, automation or imported settings file. You enable it per chat in Settings after reading what it skips and typing a confirmation phrase, and it switches off when the chat ends or the app restarts.

**Later:** Try export and import of team settings before building live sync. Teammates should be able to share model defaults and tool configuration without copying credentials or silently granting permissions.

## Credits

Nino is drawn in code; see [docs/brand](docs/brand/README.md). Provider and model logos are from [LobeHub icons](https://github.com/lobehub/lobe-icons) (MIT).

## License

MIT
