<p align="center"><img src="docs/brand/icon-1024.png" width="140" alt="Nino, a young woman with loose dark hair, drawn in black and white"></p>

# Nino

**An open-source coding agent that speaks Azerbaijani, Turkish and Russian.** It works with any model, including your own Synapse server or a local one.

![The Nino desktop app: a prompt, the reply streaming, and an edit shown as a diff](docs/media/nino-desktop.gif)

Nino grew out of [Xarı](https://github.com/Parzival-Samanyolu/xari-bulbul). It is its own app and installs beside it. On first open it offers to copy your Xarı chats, projects, settings and memory; Xarı itself is never changed.

## Why Nino

- **Your language, everywhere.** The app speaks English, Azerbaijani, Turkish and Russian.
- **Any model.** OpenRouter, Ollama Cloud, Google AI Studio (Gemini), Anthropic, OpenAI, Mistral, xAI, Groq, Cerebras, NVIDIA, Z.ai, Samanyolu AI Synapse, or any OpenAI-compatible API (local Ollama, LM Studio, vLLM). With a ChatGPT Plus or Pro plan, use **Continue with ChatGPT** instead of an API key. Switch models mid-chat with ⌘/Ctrl+K.
- **Whole jobs, done by two.** Tell Nino about a bug or a feature. She plans it and hands it to Ali, who works in the background until the tests pass, and she reads what he changed before she tells you it's done.
- **Live preview.** The site or game you work on runs beside the chat. Click a part of it and say what should change.
- **Plans you already pay for.** Connect a Gemini plan and its models join the model list, in any chat. Google's own Antigravity runs them on your computer. Your own Claude Code opens in Nino's terminal. Nino never sees either sign-in.
- **Projects.** A project keeps its instructions, files, memory and chats together. Its code folder is one setting, and chats work without a project too.
- **Nino or Ali.** Choose who answers you in **Settings › Appearance**. The name and the logo change with them, and stay after you quit: the app in Finder and the Dock, the Start menu and desktop shortcuts on Windows, and an installed launcher on Linux. On a Mac the app takes the new name when you quit, and the bold name in its menu bar stays Nino, because it is part of the signed app.
- **You stay in control.** Four permission modes (Ask, Auto-edit, Plan, Full auto). In Full auto, a delete goes ahead only when it is safe, and asks you when it isn't or might not be. You can **undo a turn's changes** in one step.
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

## Features

<details>
<summary><b>The agent</b></summary>

- **Claude Code-style loop:** tools for read, edit (exact-match replace), write, list, glob, grep, shell, web search, web fetch, a todo list, and pictures, voice, video, music and sounds. A diff for every edit, live streaming, Stop / Esc, resumable chats.
- **Model switching:** ⌘/Ctrl+K, even mid-conversation. Opens on free models only by default; favorites and recents on top; sort by newest, name, context or price. The default model is `openrouter/free`.
- **Whole jobs:** Nino hands a job to Ali with what must be true at the end and, for code, the command that proves it. When he says he's done, the app runs that command itself and gives the job back with its output until it passes; it stops when he gets nowhere, and says so. Then Nino reads the changes, sends him back or tells you. A job that closing the app cut off goes on when it opens again. Pick Ali as the one who answers, and he hands the jobs to Nino.
- **Kept in its folder:** a job's commands can write only to the project folder, temp folders and package caches, on macOS and on Linux with bubblewrap (**Settings › Permissions**). In Full auto they can also write to folders a command names itself. Unsafe deletes still ask.
- **Live preview:** the `preview` tool starts a project's dev server, or shows a plain HTML file, beside the chat. **Change a part** marks what is under the pointer; a click asks what should change and sends it to the chat with the element, its component and a picture. The page loads again when its files change, and its server stops a minute after you close it. Only pages of your own computer are shown.
- **Subagents:** wide searches and independent jobs go to Ali, who starts each one as a subagent with a fresh context, in parallel. Only their reports come back. Set their model, how many run at once, and whether they may edit.
- **Memory:** `remember` / `forget` tools keep facts across chats. Review or delete them in **Settings › Agent › Memory**.
- **Context compaction:** long chats are summarized when the window fills. `AGENTS.md`, `HARNESS.md` and `CLAUDE.md` project instructions load automatically.
- **Projects:** each has a name, a description, instructions, files, its own memory and its chats, on a page of its own. The code folder is optional. Folders you had open in Xarı became projects by themselves, with every chat.
- **Several chats at once:** background chats keep working, and you get a notification when one finishes. Quiet hours hold notifications back until they end.
- **Tasks:** one page for what needs you, what is being worked on and what is done, in every project.
- **Quick replies:** when a reply ends in a short question, its answers show as buttons. A tap sends the words; it never approves a tool.
- **Always there:** the main chat, first in the bar on the left, belongs to no project and never ends. Ask it anything. In any chat, long work runs beside the conversation: you keep talking, and what came of it is told in the same chat. In the main chat only Nino speaks; what she works on is behind her picture at the top and on **Tasks**, where you can stop it or undo its changes. If a model hits its limit you can go on with another, and what you write offline goes out once you're back. With the window closed, Nino stays in the menu bar or tray (off at first on Linux; **Settings › System**). The icon moves while Nino works and gets a dot when something waits for you. A click shows what is going on, what needs you and the next automation.
- **Quick entry:** ⌥⇧Space (Alt+Shift+Space) opens a small box over any app. The main chat answers right in it and your window stays as it is. Pick a project to start a chat there. Change it or turn it off in **Settings › System**.
- **Undo:** put back the files a turn changed, from the chat, with `/undo`, a shortcut or the changes panel.
- **Stats:** streaks, a calendar of your year, when you work, badges, model by model and fun facts, in **Settings › Usage**.
</details>

<details>
<summary><b>Gemini plan and Claude Code</b></summary>

These run the makers' own programs, unchanged, on your computer.

- **Gemini plan:** install [Google Antigravity's command](https://antigravity.google/docs/getting-started?tab=cli), then press **Connect** in **Settings › Models › Plans and accounts** and sign in on Google's own page. Its models are then in the model list (⌘/Ctrl+K) like any other: pick one in any chat, and switch to another model and back mid-chat. Nino starts `agy acp` and speaks the open [Agent Client Protocol](https://agentclientprotocol.com) with it; your permission mode, approvals and undo work as usual. Antigravity does the work, so group chats and chat titles use another model of yours. Jobs handed to the other of the two run on the plan as well. **Settings › Usage** shows the tokens it reports for each turn and what they would cost on the API.
- **Runs Claude Code:** **Settings › Models › Plans and accounts** opens your own [Claude Code](https://code.claude.com/docs/en/setup) in Nino's terminal, in the project's folder. Its sign-in and its approvals apply there, not Nino's, and Nino doesn't read it. Nino isn't made or endorsed by Anthropic.
- **API keys** for Gemini and Claude work as before, in every kind of chat.
</details>

<details>
<summary><b>Pictures, voice, video and music</b></summary>

- **In any chat:** ask for a picture, a change to one, a voiceover, a clip, music or a sound. It shows in the chat, plays there and is kept in **Media**. Ask for a file in the project and it is saved there, and **undo** takes it back.
- **Media:** one page to make things and find everything you made. Pick a model by its picture, name and price. The cost shows before you press **Make**.
- **Your Gemini plan makes pictures** through Google's own Antigravity, inside the plan's limits. Nino tries once and tells you when the limit is reached. It never moves to a paid key by itself.
- **OpenRouter:** pictures, voice and video, with its current list of models and their prices.
- **ElevenLabs:** voice, music and sounds with your own account. Press **Connect** and sign in on their page; no key to copy.
- **OpenAI and Google AI Studio keys** work too. A ChatGPT plan is for chat only: OpenAI doesn't make pictures on that sign-in.
- **Costs stay visible:** everything made is counted in usage and budgets, from the provider's reported cost or list prices.
- **Nothing paid starts without your yes.** Every picture, voice, song, sound and video that costs money asks first, with what makes it and the price, in Full auto too. What a plan covers, such as pictures on your Gemini plan or ElevenLabs credits, doesn't ask in Full auto. Nino never moves from one source to a paid one by herself. Subagents can't make media.
- **Seeing images:** models that take images see your attachments, browser screenshots and the pictures they made.
</details>

<details>
<summary><b>Permissions and safety</b></summary>

- **Modes:** Ask / Auto-edit / Plan (read-only) / Full auto. Add allow and deny rules like `bash(npm test*)` or `edit_file(src/**)`. Writes outside the project folder ask, except in Full auto, which works in any folder.
- **Deletes are looked at first:** `rm`, `git reset --hard` and similar need approval, and are allowed once only. In Full auto the app checks each one: what can be made again, is in the last commit or was made for this job goes ahead. A whole project, a disk, your home folder and things outside the folders it works in always ask. For the rest, the model is asked in a separate conversation that sees only the command, your own words and what the app saw on the disk, and anything but a clear yes asks you. Force pushes always ask. **Always ask before deleting** in Settings turns the question back on for every delete.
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

- **MCP:** connect local (command) or remote (URL) servers in **Settings › Tools › MCP servers**. Their tools follow your permission rules as `mcp__<server>__<tool>`. GitHub's hosted server is one click: **Add GitHub**, then paste a token. Servers with an account sign-in (OAuth) open it in your browser.
- **What Nino knows:** she picks the right skill herself. When one is missing she asks on one line, learns it from a reviewed list (pinned files, checked by checksum) and goes on with the job. **Settings › Tools › What Nino knows** lists them with a switch each, and `/` opens one by name. Skills for Blender and Docker are offered only while the app is on your computer. Your own go in `~/.harness/skills`.
- **Extensions:** your own tools (`.mjs`) and slash commands (`.md`), and any OpenAI-compatible provider. See [Extending Nino](#extending-nino).
</details>

<details>
<summary><b>Bots and messaging</b></summary>

Off until you switch them on in **Settings › System › Extras**, like Mixture of Agents and the models Nino runs herself.

- **Bots:** characters with their own model, instructions, picture and memory, under **Bots** at the left edge once they're on. Group chats put several bots in one room.
- **WhatsApp and iMessage:** a bot can answer you there (iMessage on macOS only).
</details>

<details>
<summary><b>Automations</b></summary>

Say it in any chat: "every morning at 8, check my mail", "remind me tomorrow at 5", "tell me when a new Node version is out". Nino sets it up, and the results arrive in the main chat.

- **Reminders, tasks and watches:** once, on a schedule, or when new mail arrives. A watch stays quiet until there is something to tell, and ends when it is done.
- **Only your own words count:** nothing in a mail, a page or a file can set one up or change one without your OK.
- **One simple list:** what runs, when it runs next and what it said, each with a switch. Change one there, or tell Nino in the chat.
- **Mail:** connected in **Settings › Tools › Email**, for every chat and not only automations. Gmail, Outlook or your own domain (IMAP/SMTP with an app password, kept in the OS keychain). You see an email in the chat before it is sent. Tools: `mail_search`, `mail_read`, `mail_draft`.
- **Notes:** an Obsidian vault, Apple Notes (macOS) or Notion, read with `notes_search` and `notes_read`. Nothing is ever changed.
- **Emails wait for you:** what an automation writes shows in the main chat, to send, edit or skip.
- **Sending, per automation:** wait for your review (the default), or send automatically within per-run and per-day limits. Nothing goes to the blocklist.
- **Disclose AI:** a button on drafts adds a disclosure line; the default is per automation and the text is editable.
- **Chained actions:** when a run ends, notify you on the desktop, WhatsApp or iMessage, and start another automation.
- **Morning brief:** off until you turn it on, with one press in the main chat. A short message there each day, at the time you choose, on what needs you, what got done and new mail. It only reads. It uses the model you chose, so it counts toward that model's cost or limits.
- **Templates:** customer follow-ups, replies to new customer emails, birthday greetings, a morning inbox digest.
</details>

<details>
<summary><b>Settings</b></summary>

Eight groups with a search box: Models, Agent, Permissions, Tools, Automations, Usage, Appearance and System. The main theme is Azerbaijan, light or dark like your computer. Carpet, Yanar Dağ, Old City, Sheki, Göygöl, Paper, Caspian and Pomegranate are there too, and Light, Dark, Black (for OLED screens) and High contrast in black and white. Or tell Nino to make you one, and share it as a file; see [Themes](docs/themes.md). One switch in Appearance turns every animation off; the system's reduced-motion setting does too. Settings can be exported and imported for your team.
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
  src/media/            pictures, voice, video, music and sounds (Gemini plan, OpenRouter, ElevenLabs, OpenAI, Google AI Studio)
  src/settings/         the settings schema (zod) with defaults
apps/desktop/           Electron app
bench/                  model benchmark: tasks, runner, published results
```

To add a built-in tool, create one file in `packages/core/src/tools/` using `defineTool(...)` and register it in `tools/index.ts`.

## Tests

```bash
pnpm test         # vitest: engine (mock provider, prompt snapshots)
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
2. **Keep shell commands inside the workspace.** Add an opt-in sandbox. A command should be able to run project tests without gaining write access to unrelated folders.
3. **Run project checks after edits.** Start hooks with one concrete case: run a project’s formatter after Nino edits a file, under the same shell permissions as a command requested in chat.
4. **Work while you're away.** Add an AFK mode that never waits for an answer: no approval prompts, not even for destructive commands or writes outside the folder, and no questions to the user. Deny rules still apply. It should ship with the sandbox, so unattended runs stay inside the workspace, and it should report the assumptions it made. Turning it on should be deliberately hard: it is off by default, it is never in the Shift+Tab cycle or the mode picker, and it can't be set from a bot, gateway, automation or imported settings file. You enable it per chat in Settings after reading what it skips and typing a confirmation phrase, and it switches off when the chat ends or the app restarts.

**Later:** Try export and import of team settings before building live sync. Teammates should be able to share model defaults and tool configuration without copying credentials or silently granting permissions.

## Credits

Nino is drawn in code; see [docs/brand](docs/brand/README.md). Provider and model logos are from [LobeHub icons](https://github.com/lobehub/lobe-icons) (MIT). The scenes of four themes are drawn from photos by Frokor, Interfase, Petar Milošević and GulyaH on Wikimedia Commons, shared under CC BY-SA; see [Themes](docs/themes.md#pictures).

## License

MIT, except the four theme scenes named above (CC BY-SA)
