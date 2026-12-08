# Mac parity: parents, blockers, and evidence

Written 2026-12-08 on Windows, for the session that continues this work on a Mac. Delete this file
once the Mac app has everything below.

The Windows app (`desktop/`) and the shared core gained these features. The Mac app
(`Sources/OpenBoard/`) has none of their UI yet and has not been built since the core changed.
Both apps had the same features before this.

## Start here

1. Export your data from the installed app as a backup. The new version adds two database
   migrations.
2. `cd core && cargo test` (71 tests passed on Windows).
3. `./build.sh` to confirm the Mac app still builds against the new core.

## What the Mac app needs

- Task panel: Parent, Sub-items, Blocked by, and Blocks, each with add, remove, and open. An archived
  linked item shows as archived and can't be opened.
- Board cards and list rows: a "Blocked" chip while a blocker is open and the item isn't done, and
  sub-item progress (done/total) on parents.
- Task panel: an Evidence list with add and remove. A GitHub pull request URL shows as `repo#46`
  (see `evidenceLabel` in `desktop/src/util.ts`). `http` and `https` links open in the browser.
  Anything else is only copied, never opened.
- ⌘L puts the cursor in the evidence box of the open work item, switching from History to Details,
  and does nothing under a dialog. It needs a menu item (`AppCommands.swift`) and a ⌘K command
  (`PaletteCommands.swift`).
- History shows the new changes readably.

## Where to look

- Reference UI: `LinkField`, `Links`, and `Evidence` in `desktop/src/panel.tsx`; `LinkChips` in
  `desktop/src/parts.tsx`; `desktop/src/state.ts`, `App.tsx`, `board.tsx`, and `palette.tsx`.
- Rules: `core/src/relations.rs` and `core/src/evidence.rs`.
- New store methods: `set_task_parent`, `set_task_blockers`, `add_task_evidence`,
  `remove_task_evidence`. `TaskItem` gained `parent_id`, `blocker_ids`, `blocked`, and `evidence`.
- `is_web_link` is not exported to Swift yet. Export it and use it rather than writing the rule again.

## Not tested on Windows

Clicking a web link in the UI (the open command was called directly), writing a path to the real
clipboard, installing the installers, and upgrading a real database.

## Done when

Everything above works on the Mac, `cargo test` passes, `./build.sh` shows no warnings, and you have
looked at the light and dark snapshots from `tools/snap.sh`.
