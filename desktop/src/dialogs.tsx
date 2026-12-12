import { signal } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";
import { agentSetups, call, storePath } from "./api";
import type { AgentSetup, Project, ThemeMode } from "./api";
import {
  activeId,
  appearance,
  attempt,
  createTask,
  exportAll,
  goTo,
  importData,
  lanes,
  newProjectOpen,
  newTaskOpen,
  openTask,
  reloadAll,
  reloadProjects,
  say,
  settingsOpen,
  showDone,
  updateProject,
} from "./state";
import type { Appearance } from "./state";
import { ICON_GROUPS } from "./icons";
import { COLORS, colorOf, iconGlyph, themeGradient } from "./util";

export const editingProject = signal<Project | null>(null);

/** The project icon field: shows the current icon and opens a grid of icons to pick from. Any emoji also works. */
function IconPicker({ value, name, onChange }: { value: string; name: string; onChange: (icon: string) => void }) {
  const [open, setOpen] = useState(false);
  const pick = (icon: string) => {
    onChange(icon);
    setOpen(false);
  };
  return (
    <div class="icon-picker">
      <span class="field-label">Icon</span>
      <button class="btn icon-field" aria-expanded={open} title="Choose an icon" onClick={() => setOpen(!open)}>
        <span class="icon-current">{iconGlyph({ icon: value, name })}</span>
        <span>{value ? "Change" : "Choose"}</span>
      </button>
      {open && (
        <div class="icon-panel">
          {ICON_GROUPS.map((g) => (
            <div key={g.name}>
              <span class="field-label">{g.name}</span>
              <div class="icon-grid">
                {g.icons.map((icon) => (
                  <button key={icon} class={`icon-cell ${icon === value ? "on" : ""}`} title={icon} onClick={() => pick(icon)}>
                    {icon}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div class="icon-custom">
            <input
              placeholder="Or paste any emoji"
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.stopPropagation();
                const v = (e.target as HTMLInputElement).value.trim();
                if (v) pick(v);
              }}
            />
            <button class="btn" onClick={() => pick("")}>
              No icon
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: preact.ComponentChildren; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div class="overlay" onMouseDown={onClose}>
      <div class={`modal ${wide ? "wide" : ""}`} onMouseDown={(e) => e.stopPropagation()}>
        <header>
          <h2>{title}</h2>
          <button class="icon-btn" onClick={onClose} title="Close">
            ✕
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

export function NewTaskDialog() {
  const [title, setTitle] = useState("");
  const [laneId, setLaneId] = useState(lanes.value.find((l) => l.status === "todo")?.id ?? lanes.value[0]?.id ?? "");
  const close = () => (newTaskOpen.value = false);
  const inProject = activeId.value !== "home" && lanes.value.length > 0;
  const create = async () => {
    if (!title.trim() || !laneId) return;
    const created = await createTask(laneId, title.trim(), true);
    close();
    if (created) openTask(created.id);
  };
  return (
    <Modal title="New work item" onClose={close}>
      {!inProject ? (
        <p class="muted pad">Open a project first, then add a work item to it.</p>
      ) : (
        <>
          <input
            class="big"
            autofocus
            placeholder="What needs doing?"
            value={title}
            onInput={(e) => setTitle((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => e.key === "Enter" && void create()}
          />
          <div class="modal-row">
            <label>
              Lane
              <select value={laneId} onChange={(e) => setLaneId((e.target as HTMLSelectElement).value)}>
                {lanes.value.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            <span class="spacer" />
            <button class="btn primary" disabled={!title.trim()} onClick={() => void create()}>
              Create
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

const MODES: ThemeMode[] = ["auto", "light", "dark"];

/** Used for both New project (no `project`) and Edit project. */
export function ProjectDialog({ project }: { project?: Project }) {
  const [name, setName] = useState(project?.name ?? "");
  const [key, setKey] = useState(project?.key ?? "");
  const [icon, setIcon] = useState(project?.icon ?? "");
  const [color, setColor] = useState(project?.color ?? "indigo");
  const [themeColors, setThemeColors] = useState<string[]>(project?.theme_colors ?? []);
  const [mode, setMode] = useState<ThemeMode>(project?.theme_mode ?? "auto");
  const [intensity, setIntensity] = useState(project?.theme_intensity ?? 50);
  const [grain, setGrain] = useState(project?.theme_grain ?? 0);
  const [confirm, setConfirm] = useState(false);
  const close = () => (project ? (editingProject.value = null) : (newProjectOpen.value = false));
  const keyTouched = useRef(!!project);

  const preview = themeGradient({
    ...(project ?? ({} as Project)),
    color,
    theme_colors: themeColors,
  } as Project);

  const submit = async () => {
    if (!name.trim()) return;
    if (project) {
      await updateProject({
        ...project,
        name: name.trim(),
        key: key.trim() || project.key,
        icon,
        color,
        theme_colors: themeColors,
        theme_mode: mode,
        theme_intensity: intensity,
        theme_grain: grain,
      });
    } else {
      const created = await attempt(() =>
        call<Project>("create_project_from", {
          draft: {
            name: name.trim(),
            key: key.trim(),
            icon,
            color,
            theme_colors: themeColors,
            theme_mode: mode,
            theme_intensity: intensity,
            theme_grain: grain,
          },
        }),
      );
      if (created) {
        await reloadProjects();
        goTo(created.id);
      }
    }
    close();
  };

  return (
    <Modal title={project ? "Project settings" : "New project"} onClose={close} wide>
      <div class="form">
        <div class="preview" style={{ background: preview, opacity: 0.35 + intensity / 160 }} />
        <label>
          Name
          <input
            autofocus
            value={name}
            onInput={async (e) => {
              const v = (e.target as HTMLInputElement).value;
              setName(v);
              if (!keyTouched.current && v.trim()) setKey(await call<string>("suggest_project_key", { name: v }).catch(() => ""));
            }}
          />
        </label>
        <label>
          Key (WEB-12)
          <input
            value={key}
            maxLength={5}
            onInput={(e) => {
              keyTouched.current = true;
              setKey((e.target as HTMLInputElement).value.toUpperCase());
            }}
          />
        </label>
        <IconPicker value={icon} name={name} onChange={setIcon} />
        <div>
          <span class="field-label">Color</span>
          <div class="swatches">
            {Object.keys(COLORS).map((c) => (
              <button key={c} class={`swatch big ${c === color ? "on" : ""}`} style={{ background: colorOf(c) }} title={c} onClick={() => setColor(c)} />
            ))}
          </div>
        </div>
        <div>
          <span class="field-label">Theme colors (up to 3, blends into a gradient)</span>
          <div class="swatches">
            {themeColors.map((c, i) => (
              <span key={i} class="color-slot">
                <input
                  type="color"
                  value={c}
                  onInput={(e) => setThemeColors(themeColors.map((x, j) => (j === i ? (e.target as HTMLInputElement).value.toUpperCase() : x)))}
                />
                <button class="icon-btn" title="Remove" onClick={() => setThemeColors(themeColors.filter((_, j) => j !== i))}>
                  ✕
                </button>
              </span>
            ))}
            {themeColors.length < 3 && (
              <button class="btn" onClick={() => setThemeColors([...themeColors, colorOf(color).toUpperCase()])}>
                + Color
              </button>
            )}
          </div>
        </div>
        <div class="two">
          <label>
            Sidebar
            <select value={mode} onChange={(e) => setMode((e.target as HTMLSelectElement).value as ThemeMode)}>
              {MODES.map((m) => (
                <option key={m} value={m}>
                  {m === "auto" ? "Match appearance" : m[0].toUpperCase() + m.slice(1)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tint {intensity}%
            <input type="range" min={0} max={100} value={intensity} onInput={(e) => setIntensity(Number((e.target as HTMLInputElement).value))} />
          </label>
        </div>
        <label>
          Grain {grain}%
          <input type="range" min={0} max={100} value={grain} onInput={(e) => setGrain(Number((e.target as HTMLInputElement).value))} />
        </label>
      </div>
      <div class="modal-row">
        {project &&
          (confirm ? (
            <>
              <span>Delete this project and all its work?</span>
              <button
                class="btn danger-btn"
                onClick={async () => {
                  await attempt(() => call("delete_project", { id: project.id }));
                  editingProject.value = null;
                  goTo("home");
                  await reloadAll();
                }}
              >
                Delete
              </button>
              <button class="btn" onClick={() => setConfirm(false)}>
                Keep
              </button>
            </>
          ) : (
            <>
              <button
                class="btn"
                onClick={async () => {
                  await attempt(() => call("set_project_archived", { id: project.id, archived: true }));
                  editingProject.value = null;
                  goTo("home");
                  await reloadAll();
                  say("Project archived.");
                }}
              >
                Archive
              </button>
              <button class="link-btn danger-link" onClick={() => setConfirm(true)}>
                Delete…
              </button>
            </>
          ))}
        <span class="spacer" />
        <button class="btn" onClick={close}>
          Cancel
        </button>
        <button class="btn primary" disabled={!name.trim()} onClick={() => void submit()}>
          {project ? "Save" : "Create"}
        </button>
      </div>
    </Modal>
  );
}

/** How to connect Claude Code, Codex, and Antigravity to the `openboard` MCP server. */
function ConnectAgents() {
  const [setup, setSetup] = useState<AgentSetup | null>(null);
  const [clientId, setClientId] = useState("claude");
  useEffect(() => void agentSetups().then(setSetup), []);
  const client = setup?.clients.find((c) => c.id === clientId);
  const copy = async (text: string) => {
    const copied = await attempt(async () => {
      await navigator.clipboard.writeText(text);
      return true;
    });
    if (copied) say("Copied.");
  };
  return (
    <div>
      <span class="field-label">Connect an AI agent</span>
      <p class="muted small">
        Claude Code, Codex, and Antigravity can read and change your work items through OpenBoard's MCP server. Changes show here within a second.
      </p>
      {setup && client && (
        <>
          <div class="tabs">
            {setup.clients.map((c) => (
              <button key={c.id} class={c.id === clientId ? "on" : ""} onClick={() => setClientId(c.id)}>
                {c.name}
              </button>
            ))}
          </div>
          <p class="muted small">{client.intro}</p>
          {client.snippets.map((snippet) => (
            <div class="snippet" key={snippet.label}>
              <div class="snippet-head">
                <span class="field-label">{snippet.label}</span>
                <button class="btn" onClick={() => void copy(snippet.text)}>
                  Copy
                </button>
              </div>
              <pre>
                <code>{snippet.text}</code>
              </pre>
            </div>
          ))}
          <p class="muted small">{client.check}</p>
          {!setup.found && (
            <p class="muted small">
              The <code>openboard</code> command wasn't found next to this app, so these lines assume it is on your PATH.
            </p>
          )}
        </>
      )}
    </div>
  );
}

export function SettingsDialog() {
  const [path, setPath] = useState("");
  useEffect(() => void storePath().then(setPath), []);
  const close = () => (settingsOpen.value = false);
  return (
    <Modal title="Settings" onClose={close} wide>
      <div class="form">
        <label>
          Appearance
          <select value={appearance.value} onChange={(e) => (appearance.value = (e.target as HTMLSelectElement).value as Appearance)}>
            <option value="system">Match Windows</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <label class="check">
          <input type="checkbox" checked={showDone.value} onChange={(e) => (showDone.value = (e.target as HTMLInputElement).checked)} />
          Show done work on boards and lists
        </label>
        <div>
          <span class="field-label">Your data</span>
          <div class="btn-row">
            <button class="btn" onClick={() => void exportAll()}>
              Export all…
            </button>
            <button class="btn" onClick={() => void importData("merge")}>
              Import (merge)…
            </button>
            <button class="btn" onClick={() => void importData("replace")}>
              Import (replace all)…
            </button>
          </div>
          <p class="muted small">
            One SQLite file, kept locally:
            <br />
            <code>{path}</code>
          </p>
        </div>
        <ConnectAgents />
      </div>
    </Modal>
  );
}
