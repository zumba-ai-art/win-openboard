import { computed, effect, signal } from "@preact/signals";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import { call, exportFile, importFile, openLink } from "./api";
import type { Change, Label, Lane, Module, Project, Status, Task } from "./api";
import { isWebLink } from "./util";

export type ProjectTab = "board" | "list" | "modules" | "labels" | "archive";
export type Appearance = "system" | "light" | "dark";

const saved = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
};
const persisted = <T,>(key: string, fallback: T) => {
  const s = signal<T>(saved(key, fallback));
  effect(() => localStorage.setItem(key, JSON.stringify(s.value)));
  return s;
};

// --- navigation and settings -------------------------------------------------------------------
export const projects = signal<Project[]>([]);
export const activeId = persisted<string>("activeId", "home"); // "home" or a project id
export const tab = persisted<ProjectTab>("tab", "board");
export const appearance = persisted<Appearance>("appearance", "system");
export const sidebarVisible = persisted<boolean>("sidebarVisible", true);
export const showDone = persisted<boolean>("showDone", true);
export const selectedTaskId = signal<string | null>(null);
export const paletteOpen = signal(false);
export const newTaskOpen = signal(false);
export const newProjectOpen = signal(false);
export const settingsOpen = signal(false);
export const toast = signal<string | null>(null);
/** Ctrl+L: the task panel puts the cursor in its evidence box, then clears this. */
export const evidenceWanted = signal(false);

// --- data of the open project ------------------------------------------------------------------
export const lanes = signal<Lane[]>([]);
export const tasks = signal<Task[]>([]);
export const labels = signal<Label[]>([]);
export const modules = signal<Module[]>([]);
export const archived = signal<Task[]>([]);
// Home shows work across every project.
export const allTasks = signal<Task[]>([]);

export const activeProject = computed(() => projects.value.find((p) => p.id === activeId.value));
export const selectedTask = computed(() => {
  const id = selectedTaskId.value;
  if (!id) return undefined;
  return tasks.value.find((t) => t.id === id) ?? allTasks.value.find((t) => t.id === id);
});

let toastTimer = 0;
export function say(message: string) {
  toast.value = message;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.value = null), 3500);
}

/** Runs a core call; a failure becomes a toast instead of an unhandled rejection. */
export async function attempt<T>(work: () => Promise<T>): Promise<T | undefined> {
  try {
    return await work();
  } catch (error) {
    say(String(error));
    return undefined;
  }
}

export async function reloadProjects() {
  const list = await call<Project[]>("projects", { include_archived: false });
  projects.value = list;
  if (activeId.value !== "home" && !list.some((p) => p.id === activeId.value)) {
    activeId.value = "home";
  }
}

export async function reloadProjectData() {
  const id = activeId.value;
  if (id === "home") {
    const all = await Promise.all(projects.value.map((p) => call<Task[]>("tasks", { project_id: p.id })));
    allTasks.value = all.flat();
    return;
  }
  const [l, t, lb, m, a] = await Promise.all([
    call<Lane[]>("lanes", { project_id: id }),
    call<Task[]>("tasks", { project_id: id }),
    call<Label[]>("labels", { project_id: id }),
    call<Module[]>("modules", { project_id: id }),
    call<Task[]>("archived_tasks", { project_id: id }),
  ]);
  // Ignore the answer if the user moved to another project meanwhile.
  if (activeId.value !== id) return;
  lanes.value = l;
  tasks.value = t;
  labels.value = lb;
  modules.value = m;
  archived.value = a;
}

export async function reloadAll() {
  await attempt(async () => {
    await reloadProjects();
    await reloadProjectData();
  });
}

export function goTo(id: string) {
  if (id === activeId.value) return;
  selectedTaskId.value = null;
  lanes.value = [];
  tasks.value = [];
  labels.value = [];
  modules.value = [];
  archived.value = [];
  activeId.value = id;
}

// Reload data whenever the open page changes.
effect(() => {
  void activeId.value;
  void projects.value.length;
  void reloadProjectData().catch((e) => say(String(e)));
});

/** The core wrote from another process (the `openboard` command, an agent): refresh. */
export async function watchStore() {
  await listen("store-changed", () => void reloadAll());
}

// --- helpers -----------------------------------------------------------------------------------
export const tasksByLane = (laneId: string) =>
  tasks.value.filter((t) => t.lane_id === laneId).sort((a, b) => a.sort_order - b.sort_order);

export const taskCode = (task: Task) => {
  const project = projects.value.find((p) => p.id === task.project_id);
  return `${project?.key ?? ""}-${task.number}`;
};

export function openTask(id: string | null) {
  selectedTaskId.value = id;
}

// --- actions -----------------------------------------------------------------------------------
export async function createTask(laneId: string, title: string, atTop = false) {
  const created = await attempt(() => call<Task>("create_task", { lane_id: laneId, title, at_top: atTop }));
  if (created) {
    await reloadProjectData();
    return created;
  }
}

export async function saveTask(task: Task) {
  const saved_ = await attempt(() => call<Task>("update_task", { task }));
  if (saved_) await reloadProjectData();
  return saved_;
}

export async function setLabels(taskId: string, labelIds: string[]) {
  await attempt(() => call<Task>("set_task_labels", { task_id: taskId, label_ids: labelIds }));
  await reloadProjectData();
}

export async function setParent(taskId: string, parentId: string | null) {
  await attempt(() => call<Task>("set_task_parent", { id: taskId, parent_id: parentId }));
  await reloadProjectData();
}

export async function setBlockers(taskId: string, blockerIds: string[]) {
  await attempt(() => call<Task>("set_task_blockers", { id: taskId, blocker_ids: blockerIds }));
  await reloadProjectData();
}

/** Whether it was added, so the box keeps a refused entry for fixing. */
export async function addEvidence(taskId: string, target: string) {
  const added = await attempt(() => call<Task>("add_task_evidence", { id: taskId, target }));
  await reloadProjectData();
  return added !== undefined;
}

export async function removeEvidence(taskId: string, target: string) {
  await attempt(() => call<Task>("remove_task_evidence", { id: taskId, target }));
  await reloadProjectData();
}

/** A web link opens in the browser. A file path is only ever copied. */
export async function useEvidence(target: string) {
  if (isWebLink(target)) {
    await attempt(() => openLink(target));
    return;
  }
  const copied = await attempt(async () => {
    await navigator.clipboard.writeText(target);
    return true;
  });
  if (copied) say("Path copied.");
}

export async function moveTask(id: string, laneId: string, index: number) {
  // Move locally first so the card doesn't jump back while the core answers.
  const lane = lanes.value.find((l) => l.id === laneId);
  const current = tasks.value.find((t) => t.id === id);
  if (lane && current) {
    const without = tasksByLane(laneId).filter((t) => t.id !== id);
    without.splice(index, 0, current);
    const order = new Map(without.map((t, i) => [t.id, i]));
    tasks.value = tasks.value.map((t) =>
      t.id === id
        ? { ...t, lane_id: laneId, status: lane.status, sort_order: order.get(id)! }
        : t.lane_id === laneId
          ? { ...t, sort_order: order.get(t.id) ?? t.sort_order }
          : t,
    );
  }
  await attempt(() => call<Task>("move_task", { id, lane_id: laneId, index }));
  await reloadProjectData();
}

export async function setStatus(id: string, status: Status) {
  await attempt(() => call<Task>("set_task_status", { id, status }));
  await reloadProjectData();
}

export async function archiveTask(id: string) {
  await attempt(() => call<Task>("archive_task", { id }));
  if (selectedTaskId.value === id) selectedTaskId.value = null;
  await reloadProjectData();
  say("Archived. Find it under Archive.");
}

export async function restoreTask(id: string) {
  await attempt(() => call<Task>("restore_task", { id }));
  await reloadProjectData();
}

export async function deleteTask(id: string) {
  await attempt(() => call<void>("delete_task", { id }));
  if (selectedTaskId.value === id) selectedTaskId.value = null;
  await reloadProjectData();
}

export const historyOf = (taskId: string) => call<Change[]>("task_history", { task_id: taskId });

export async function createProject(name: string): Promise<Project | undefined> {
  const created = await attempt(() => call<Project>("create_project", { name }));
  if (created) {
    await reloadProjects();
    goTo(created.id);
  }
  return created;
}

export async function updateProject(project: Project) {
  await attempt(() => call<Project>("update_project", { project }));
  await reloadProjects();
}

export async function exportAll(projectId?: string) {
  const name = projectId ? (projects.value.find((p) => p.id === projectId)?.name ?? "project") : "OpenBoard";
  const path = await save({
    defaultPath: `${name}.json`,
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (!path) return;
  const ok = await attempt(async () => {
    await exportFile(path, projectId);
    return true;
  });
  if (ok) say("Exported.");
}

export async function importData(mode: "merge" | "replace") {
  const path = await open({ multiple: false, filters: [{ name: "JSON", extensions: ["json"] }] });
  if (typeof path !== "string") return;
  const summary = await attempt(() => importFile(path, mode));
  if (summary) {
    await reloadAll();
    say(`Imported ${summary.projects} projects and ${summary.tasks} work items.`);
  }
}

// --- appearance --------------------------------------------------------------------------------
const media = window.matchMedia("(prefers-color-scheme: dark)");
export const isDark = signal(media.matches);
media.addEventListener("change", (e) => (isDark.value = e.matches));
effect(() => {
  const dark = appearance.value === "dark" || (appearance.value === "system" && isDark.value);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
});
