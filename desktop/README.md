# OpenBoard for Windows

A Tauri 2 shell around the same Rust core (`../core`) the macOS app uses. The core owns every rule, the
SQLite file, search, JSON export/import, and the `openboard` agent command; this folder is only the window.

- `src-tauri/` Rust: opens the store, exposes it to the UI through one command (`core_call`, a table of
  the core's methods in `src/lib.rs`), file export/import, and a thread that watches SQLite's
  `data_version` so changes made by the `openboard` command or an MCP agent show up within a second.
- `src/` the UI: Preact + TypeScript, no UI framework beyond that. `state.ts` holds app state and actions,
  `board.tsx` the Kanban board (HTML5 drag and drop) and list, `panel.tsx` the task panel, `palette.tsx`
  the Ctrl+K search and commands, `pages.tsx` Home, Modules, Labels, Archive, `dialogs.tsx` new work
  item, project settings with themes, and Settings.

## Data

`%APPDATA%\OpenBoard\OpenBoard.sqlite`. Set `OPENBOARD_STORE` to use another file. For development,
`OPENBOARD_SEED=..\samples\sample-data.json` loads the sample data into an empty store.

## Build

Needs Rust (MSVC toolchain, with the Visual Studio Build Tools), Node 20+, and the WebView2 runtime
(already part of Windows 11).

```powershell
cd desktop
npm install
npm run tauri dev                 # run with hot reload
npm run tauri build -- --no-bundle   # just the exe: target\release\openboard-desktop.exe
npm run tauri build               # also the NSIS and MSI installers (downloads their tooling)
```

If Windows' 260-character path limit gets in the way of the Rust build, point `CARGO_TARGET_DIR` at a
short folder such as `C:\obt`.

## The agent command on Windows

`cargo build --release --bin openboard` in `../core` produces `openboard.exe`. Put it on your PATH and
add it to Claude Code with `claude mcp add openboard -- openboard mcp`. It reads and writes the same
database the app uses.

## What is different from the macOS app

| macOS | Windows |
| --- | --- |
| ⌘ shortcuts | Ctrl shortcuts (Ctrl+K, Ctrl+N, Ctrl+B, Ctrl+0, Ctrl+1..9, Ctrl+Shift+E/I) |
| Liquid Glass, vibrancy | Themed gradient backdrop and a rounded page card |
| SF Symbols, SF Symbol picker | Emoji icons (known symbol names map to a glyph, else the first letter) |
| Live-preview Markdown editor | Edit / Preview toggle; preview renders headings, lists, checklists, code |
| Two-finger swipe between projects | Click, or Ctrl+1..9 |
| Daily JSON backup, sidebar peek, app icon styles | Not ported yet |
