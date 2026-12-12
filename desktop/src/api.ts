import { invoke } from "@tauri-apps/api/core";

export type Status = "backlog" | "todo" | "doing" | "done";
export type Priority = "none" | "low" | "medium" | "high" | "urgent";
export type Kind = "task" | "bug" | "feature" | "improvement";
export type ThemeMode = "auto" | "light" | "dark";

export interface Project {
  id: string;
  name: string;
  notes: string;
  archived: boolean;
  sort_order: number;
  created_at: number;
  key: string;
  icon: string;
  color: string;
  theme_colors: string[];
  theme_mode: ThemeMode;
  theme_intensity: number;
  theme_grain: number;
}

export interface Lane {
  id: string;
  project_id: string;
  name: string;
  status: Status;
  sort_order: number;
}

export interface Task {
  id: string;
  project_id: string;
  lane_id: string;
  number: number;
  title: string;
  notes: string;
  status: Status;
  priority: Priority;
  due_date: string | null;
  sort_order: number;
  created_at: number;
  completed_at: number | null;
  label_ids: string[];
  kind: Kind;
  cycle_id: string | null;
  module_id: string | null;
  archived_at: number | null;
  parent_id: string | null;
  blocker_ids: string[];
  /** Worked out by the core: a blocker is still neither done nor archived. */
  blocked: boolean;
  /** Links and file paths that show the work was done. */
  evidence: string[];
}

export interface Label {
  id: string;
  project_id: string;
  name: string;
  color: string;
  sort_order: number;
}

export interface Module {
  id: string;
  project_id: string;
  name: string;
  description: string;
  sort_order: number;
}

export interface Change {
  task_id: string;
  at: number;
  field: string;
  old_value: string;
  new_value: string;
}

export interface SearchResults {
  projects: Project[];
  tasks: Task[];
  modules: Module[];
}

/** One call into the Rust core (see `core_call` in src-tauri/src/lib.rs). */
export function call<T>(method: string, args: Record<string, unknown> = {}): Promise<T> {
  return invoke<T>("core_call", { method, args });
}

export const exportFile = (path: string, projectId?: string) =>
  invoke<void>("export_file", { path, projectId: projectId ?? null });
export const importFile = (path: string, mode: "merge" | "replace") =>
  invoke<{ projects: number; tasks: number }>("import_file", { path, mode });
export const storePath = () => invoke<string>("store_path");

export interface ClientSetup {
  id: string;
  name: string;
  intro: string;
  snippets: { label: string; text: string }[];
  check: string;
}
export interface AgentSetup {
  command: string;
  /** False when `openboard` isn't installed beside the app, so the snippets assume it is on the PATH. */
  found: boolean;
  clients: ClientSetup[];
}
/** How to connect Claude Code, Codex, and Antigravity to `openboard mcp`. */
export const agentSetups = () => invoke<AgentSetup>("agent_setups");
/** Opens an http or https link in the browser; the app refuses anything else. */
export const openLink = (url: string) => invoke<void>("open_link", { url });

export const PRIORITIES: Priority[] = ["none", "low", "medium", "high", "urgent"];
export const KINDS: Kind[] = ["task", "bug", "feature", "improvement"];
export const STATUSES: Status[] = ["backlog", "todo", "doing", "done"];
