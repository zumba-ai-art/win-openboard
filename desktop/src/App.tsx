import { useEffect } from "preact/hooks";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Board, TaskList } from "./board";
import { NewTaskDialog, ProjectDialog, SettingsDialog, editingProject } from "./dialogs";
import { Palette } from "./palette";
import { Archive, Home, Labels, Modules } from "./pages";
import { TaskPanel } from "./panel";
import { ProjectIcon } from "./parts";
import {
  activeId,
  activeProject,
  archived,
  evidenceWanted,
  exportAll,
  goTo,
  importData,
  newProjectOpen,
  newTaskOpen,
  openTask,
  paletteOpen,
  projects,
  selectedTaskId,
  settingsOpen,
  showDone,
  sidebarVisible,
  tab,
  toast,
  watchStore,
  reloadAll,
} from "./state";
import type { ProjectTab } from "./state";
import { colorOf, themeGradient } from "./util";

function WindowControls() {
  const win = getCurrentWindow();
  return (
    <div class="win-controls">
      <button title="Minimize" onClick={() => void win.minimize()}>
        <svg width="10" height="10" viewBox="0 0 10 10"><path d="M0 5h10" stroke="currentColor" /></svg>
      </button>
      <button title="Maximize" onClick={() => void win.toggleMaximize()}>
        <svg width="10" height="10" viewBox="0 0 10 10"><rect x=".5" y=".5" width="9" height="9" fill="none" stroke="currentColor" /></svg>
      </button>
      <button class="close" title="Close" onClick={() => void win.close()}>
        <svg width="10" height="10" viewBox="0 0 10 10"><path d="M0 0l10 10M10 0L0 10" stroke="currentColor" /></svg>
      </button>
    </div>
  );
}

function Titlebar() {
  const project = activeProject.value;
  return (
    <div class="titlebar" data-tauri-drag-region onDblClick={() => void getCurrentWindow().toggleMaximize()}>
      <button class="icon-btn" title="Toggle sidebar (Ctrl+B)" onClick={() => (sidebarVisible.value = !sidebarVisible.value)}>
        ☰
      </button>
      <span class="title-name" data-tauri-drag-region>
        {project ? project.name : "Home"}
      </span>
      <span class="spacer" data-tauri-drag-region />
      <button class="search-btn" onClick={() => (paletteOpen.value = true)}>
        Search or run a command <kbd>Ctrl K</kbd>
      </button>
      <WindowControls />
    </div>
  );
}

function Sidebar() {
  return (
    <nav class="sidebar">
      <button class={`nav-item ${activeId.value === "home" ? "on" : ""}`} onClick={() => goTo("home")}>
        <span class="picon">⌂</span> Home
      </button>
      <div class="nav-title">
        Projects
        <button class="icon-btn" title="New project (Ctrl+Shift+N)" onClick={() => (newProjectOpen.value = true)}>
          +
        </button>
      </div>
      <div class="nav-list">
        {projects.value.map((p, i) => (
          <button
            key={p.id}
            class={`nav-item ${activeId.value === p.id ? "on" : ""}`}
            onClick={() => goTo(p.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              editingProject.value = p;
            }}
            title={i < 9 ? `Ctrl+${i + 1}` : undefined}
          >
            <ProjectIcon project={p} />
            <span class="nav-name">{p.name}</span>
            <span class="nav-key">{p.key}</span>
          </button>
        ))}
        {projects.value.length === 0 && <p class="muted pad">No projects yet.</p>}
      </div>
      <div class="sidebar-foot">
        <button class="nav-item" onClick={() => (settingsOpen.value = true)}>
          <span class="picon">⚙</span> Settings
        </button>
      </div>
    </nav>
  );
}

const TABS: [ProjectTab, string][] = [
  ["board", "Board"],
  ["list", "List"],
  ["modules", "Modules"],
  ["labels", "Labels"],
  ["archive", "Archive"],
];

function ProjectPage() {
  const project = activeProject.value;
  if (!project) return null;
  return (
    <div class="project-page">
      <header class="page-head">
        <h1>
          <ProjectIcon project={project} size={26} /> {project.name} <span class="muted key">{project.key}</span>
        </h1>
        <div class="tabs">
          {TABS.map(([id, label]) => (
            <button key={id} class={tab.value === id ? "on" : ""} onClick={() => (tab.value = id)}>
              {label}
              {id === "archive" && archived.value.length > 0 ? ` ${archived.value.length}` : ""}
            </button>
          ))}
        </div>
        <span class="spacer" />
        <label class="toggle" title="Show done work">
          <input type="checkbox" checked={showDone.value} onChange={(e) => (showDone.value = (e.target as HTMLInputElement).checked)} />
          Done
        </label>
        <button class="btn" title="Project settings" onClick={() => (editingProject.value = project)}>
          ⚙
        </button>
        <button class="btn primary" title="New work item (Ctrl+N)" onClick={() => (newTaskOpen.value = true)}>
          + New
        </button>
      </header>
      <div class="page-body">
        {tab.value === "board" && <Board />}
        {tab.value === "list" && <TaskList />}
        {tab.value === "modules" && <Modules />}
        {tab.value === "labels" && <Labels />}
        {tab.value === "archive" && <Archive />}
      </div>
    </div>
  );
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey && !e.metaKey) {
        if (e.key === "Escape" && selectedTaskId.value && !paletteOpen.value) openTask(null);
        return;
      }
      const k = e.key.toLowerCase();
      const run = (fn: () => void) => {
        e.preventDefault();
        fn();
      };
      if (k === "k") run(() => (paletteOpen.value = !paletteOpen.value));
      else if (k === "n" && e.shiftKey) run(() => (newProjectOpen.value = true));
      else if (k === "n") run(() => (newTaskOpen.value = true));
      else if (k === "b") run(() => (sidebarVisible.value = !sidebarVisible.value));
      else if (k === "l" && !e.shiftKey)
        run(() => {
          // Only with a work item open and nothing over the window.
          if (document.querySelector(".panel") && !document.querySelector(".overlay")) evidenceWanted.value = true;
        });
      else if (k === "0") run(() => goTo("home"));
      else if (k === "," ) run(() => (settingsOpen.value = true));
      else if (k === "e" && e.shiftKey) run(() => void exportAll());
      else if (k === "i" && e.shiftKey) run(() => void importData("merge"));
      else if (/^[1-9]$/.test(k)) {
        const p = projects.value[Number(k) - 1];
        if (p) run(() => goTo(p.id));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

export function App() {
  useShortcuts();
  useEffect(() => {
    void reloadAll();
    void watchStore();
  }, []);

  const project = activeProject.value;
  const bg = themeGradient(project) || "linear-gradient(135deg, var(--accent), var(--accent))";
  const tint = (project?.theme_intensity ?? 50) / 100;
  const grain = (project?.theme_grain ?? 0) / 100;
  const mode = project?.theme_mode ?? "auto";

  return (
    <div
      class={`app ${sidebarVisible.value ? "" : "no-sidebar"} sidebar-${mode}`}
      style={{ "--theme-bg": bg, "--tint": String(0.1 + tint * 0.55), "--grain": String(grain), "--accent": colorOf(project?.color ?? "indigo") } as never}
    >
      <div class="backdrop" />
      <Titlebar />
      <div class="frame">
        {sidebarVisible.value && <Sidebar />}
        <main class="page">{activeId.value === "home" ? <Home /> : <ProjectPage />}</main>
        {selectedTaskId.value && <TaskPanel />}
      </div>
      {paletteOpen.value && <Palette />}
      {newTaskOpen.value && <NewTaskDialog />}
      {newProjectOpen.value && <ProjectDialog />}
      {editingProject.value && <ProjectDialog key={editingProject.value.id} project={editingProject.value} />}
      {settingsOpen.value && <SettingsDialog />}
      {toast.value && <div class="toast">{toast.value}</div>}
    </div>
  );
}
