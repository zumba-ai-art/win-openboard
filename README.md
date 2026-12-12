<p align="center">
  <img src="site/shared/icons/columns-light.png" alt="" width="96" height="96">
</p>

<h1 align="center">OpenBoard for Windows</h1>

<p align="center"><b>Plan. Organize. Execute.</b><br>
A small, local project manager for one person, now on Windows, with room for your AI agents.</p>

<p align="center">
  <a href="https://github.com/zumba-ai-art/win-openboard/releases">Download</a> ·
  <a href="#build-and-install">Build from source</a> ·
  <a href="#agents">Agents</a> ·
  <a href="desktop/README.md">Developer notes</a> ·
  <a href="https://github.com/igorsyrbu/openboard">Original Mac app</a>
</p>

<p align="center"><img src="screenshots/board-dark.png" alt="OpenBoard on Windows: a project's Kanban board with a purple theme in dark mode, with the task panel open on the right." width="900"></p>

This is a Windows port of [OpenBoard](https://github.com/igorsyrbu/openboard) by Igor Syrbu, a project
manager that has no accounts, no cloud, and no seats. Your data stays in one SQLite file on your PC,
and you can export it as JSON whenever you like.

The Mac app is SwiftUI on top of a Rust core. This fork keeps the Rust core as it is, which holds every
rule, the storage, search, import and export, and the agent command, and replaces the SwiftUI window
with a [Tauri](https://tauri.app) app, so the two stay compatible: the same database and export files
open in both.

| The whole app | Installer | Memory when idle | Accounts to make |
| --- | --- | --- | --- |
| 4.7 MB | 2.0 MB | about 30 MB | 0 |

Measured on Windows 11 with an empty database: the release `openboard-desktop.exe`, the NSIS installer
(which also carries the 1.6 MB `openboard.exe` agent command), and the app's working set a few seconds
after launch (one reading, not an average).

<p align="center">
  <img src="screenshots/board-light.png" alt="Another project's board in light mode with a teal theme." width="440">
  <img src="screenshots/palette-dark.png" alt="The Ctrl+K palette searching for 'kitchen' across every project." width="440">
</p>

<p align="center"><sub>Screenshots of the running app with <code>samples/sample-data.json</code> loaded.</sub></p>

## Download

Get the installer from the [Releases page](https://github.com/zumba-ai-art/win-openboard/releases):

- `OpenBoard-<version>-x64-setup.exe` installs for the current user. This is the one most people want.
- `OpenBoard-<version>-x64.msi` is for managed or enterprise installs.
- `SHA256SUMS.txt` lists the checksum of each file: compare it with `Get-FileHash <file>` in PowerShell.

Windows 10 or 11 on x64. Releases are pre-releases for now because the installers aren't code-signed:
SmartScreen shows "Windows protected your PC" (choose **More info**, then **Run anyway**), and some antivirus
products flag unsigned executables on heuristics. See [Build and install](#build-and-install) if you would
rather build it yourself. Your data stays in one file, `%APPDATA%\OpenBoard\OpenBoard.sqlite`.

## Features

- **Kanban or List.** Backlog as the first column, your own lanes after it. Drag a card between lanes,
  double-click a lane to rename it, add lanes at the end of the board.
- **Work items** with ids like `WEB-12`, four types, five priorities, colored labels, due dates,
  modules, and notes.
- **Sub-items and blockers**: give a work item a parent, or say what blocks it, within a project. It shows
  as **Blocked** until every blocker is done or archived, and a parent shows how many sub-items are done.
  Agents can set and filter both.
- **Evidence**: keep the proof on the work item, such as a pull request (shown as `repo#46`) or a log file.
  Web links open in your browser; file paths are only copied. Agents can add it and list done work without any.
- **Task panel** beside the board with Details and **History**: every change to a work item, one entry
  per change, what it was and what it became, with the time. Title and notes save themselves.
- **Notes in Markdown**: headings, lists, checklists, quotes, code, bold, italic, and links, shown formatted
  with an Edit / Preview toggle.
- **A theme per project**: up to three colors blended into a gradient, a light or dark sidebar, tint, and
  grain, with an emoji as its icon.
- **Home** (Ctrl+0): what's overdue, due this week, and in progress across every project, and how far
  along each project is.
- **Ctrl+K** searches every project (titles, ids, notes, labels, modules; words in any order, any
  language) and runs commands.
- **Archive** work items: off the board and out of search, history kept, back in a click.
- **Your data**: one SQLite file, export everything or one project as JSON, import merged or
  replacing. The file is `%APPDATA%\OpenBoard\OpenBoard.sqlite`; set `OPENBOARD_STORE` to use another.
- **Agents**: the `openboard` command and its MCP server let Claude, Codex, or any agent list, add,
  edit, move, and archive work items. The window shows each change within a second. The installer
  includes the command, and Settings shows how to connect Claude Code, Codex, and Antigravity to it,
  with lines to copy. See [AGENTS.md](AGENTS.md).

### Shortcuts

| | |
| --- | --- |
| Ctrl+K | Search and commands |
| Ctrl+N / Ctrl+Shift+N | New work item / new project |
| Ctrl+B | Show or hide the sidebar |
| Ctrl+L | Add evidence to the open work item |
| Ctrl+0, Ctrl+1 to 9 | Home, the first nine projects |
| Ctrl+Shift+E / Ctrl+Shift+I | Export / import JSON |
| Ctrl+, | Settings |
| Esc | Close the task panel |

### Compared with the Mac app

Not ported yet: Liquid Glass and vibrancy (the Windows app uses a themed gradient and a rounded page
card instead), SF Symbol icons (emoji only; a Mac project's symbol shows as a matching glyph or its first
letter), the live-preview Markdown editor, swiping between projects, pins and folding sidebar sections,
the daily JSON backup, the sidebar peek, and the choice of app icons.

## Build and install

Windows 10 or 11 on x64. You need [Rust](https://rustup.rs) with the MSVC toolchain (the Visual Studio
Build Tools with the C++ workload), [Node.js](https://nodejs.org) 20 or later, and the WebView2 runtime,
which Windows 11 already has.

```powershell
git clone https://github.com/zumba-ai-art/win-openboard
cd win-openboard\desktop
npm install
npm run tauri dev                      # run with hot reload
npm run tauri build                    # exe, NSIS installer, and MSI
```

The installers land in `desktop\src-tauri\target\release\bundle\`. They aren't code-signed, so SmartScreen
says "Windows protected your PC": choose **More info**, then **Run anyway**. The first `tauri build` downloads
the NSIS and WiX tooling.

Unsigned executables can also trip antivirus heuristics. Kaspersky flagged and deleted a local build of
`openboard-desktop.exe` as `VHO:Trojan-Dropper.Win32.Injector.gen`, a heuristic verdict (it reacts to how an
unknown file behaves, not to known malware). The source here is all there is to it, so read it, build it
yourself, and add an exclusion for your build folder if your antivirus does the same.

Try it with test data: **Settings > Import (merge)** and pick `samples\sample-data.json`.

If the Rust build fails on a very long path, point `CARGO_TARGET_DIR` at a short folder like `C:\obt`.
More in [desktop/README.md](desktop/README.md).

## Agents

The installer puts `openboard.exe` next to the app. Open **Settings**, then **Connect an AI agent**: it
shows the exact path on your PC and the lines to paste for Claude Code, Codex, and Antigravity. The same
steps in short, with the command on your PATH:

```powershell
claude mcp add --scope user openboard -- openboard mcp    # Claude Code
codex mcp add openboard -- openboard mcp                  # Codex
```

If you build from source instead, build the command yourself:

```powershell
cd core
cargo build --release --bin openboard           # target\release\openboard.exe: put it on your PATH
openboard help                                  # the guide, for people and agents
openboard add WEB "Fix the footer links" --label Bug
```

Agents use the same names and rules as the app, and archive instead of delete. They read and write the
same database as the window. The full guide is [AGENTS.md](AGENTS.md); note that its data-path line
describes the Mac, and on Windows the file is `%APPDATA%\OpenBoard\OpenBoard.sqlite`.

## How it's built

```text
Tauri window: Preact + TypeScript UI (desktop/src)
   |  one Tauri command, core_call (desktop/src-tauri)
Rust core (core/): models, rules, SQLite, export and import, the agent command
```

The Mac app (`Sources/`, `build.sh`) is untouched, and so is the website in [site/](site/README.md). The
changes to the core are small: a per-platform default data path, serde derives on the four types the UI
sends and receives, and two tests that no longer delete a database file that is still open, which
Windows forbids. CI for Windows is in `.github/workflows/windows.yml`.

## Staying in step with upstream

```powershell
git remote add upstream https://github.com/igorsyrbu/openboard.git
git fetch upstream
git merge upstream/main
```

Core changes upstream flow into the Windows app for free. Only the UI in `desktop/src` has to follow new
features by hand.

## Credits and license

OpenBoard is by [Igor Syrbu](https://github.com/igorsyrbu); the design, the Rust core, and the Mac app
are theirs. This Windows port is a fork, released under the same [MIT](LICENSE) license.
