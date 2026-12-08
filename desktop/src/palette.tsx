import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { call } from "./api";
import type { SearchResults } from "./api";
import { ProjectIcon, StatusDot } from "./parts";
import {
  activeId,
  appearance,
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
  sidebarVisible,
  showDone,
  tab,
} from "./state";
import type { ProjectTab } from "./state";

interface Item {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon?: preact.ComponentChildren;
  run: () => void;
}

const empty: SearchResults = { projects: [], tasks: [], modules: [] };

export function Palette() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResults>(empty);
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, []);

  useEffect(() => {
    if (!query.trim()) return setResults(empty);
    let alive = true;
    call<SearchResults>("search", { query, limit: 12 }).then((r) => alive && setResults(r));
    return () => {
      alive = false;
    };
  }, [query]);

  const close = () => (paletteOpen.value = false);
  const go = (project: string, to?: ProjectTab) => {
    goTo(project);
    if (to) tab.value = to;
  };

  const commands: Item[] = useMemo(() => {
    const inProject = activeId.value !== "home";
    const list: Item[] = [
      { id: "c-home", group: "Commands", label: "Go to Home", hint: "Ctrl+0", run: () => go("home") },
      { id: "c-new-task", group: "Commands", label: "New work item", hint: "Ctrl+N", run: () => (newTaskOpen.value = true) },
      { id: "c-new-project", group: "Commands", label: "New project", hint: "Ctrl+Shift+N", run: () => (newProjectOpen.value = true) },
      { id: "c-sidebar", group: "Commands", label: "Toggle sidebar", hint: "Ctrl+B", run: () => (sidebarVisible.value = !sidebarVisible.value) },
      { id: "c-done", group: "Commands", label: "Show or hide done work", run: () => (showDone.value = !showDone.value) },
      { id: "c-light", group: "Commands", label: "Appearance: Light", run: () => (appearance.value = "light") },
      { id: "c-dark", group: "Commands", label: "Appearance: Dark", run: () => (appearance.value = "dark") },
      { id: "c-system", group: "Commands", label: "Appearance: Match system", run: () => (appearance.value = "system") },
      { id: "c-export", group: "Commands", label: "Export everything as JSON…", hint: "Ctrl+Shift+E", run: () => void exportAll() },
      { id: "c-export-p", group: "Commands", label: "Export this project as JSON…", run: () => inProject && void exportAll(activeId.value) },
      { id: "c-import", group: "Commands", label: "Import JSON (merge)…", hint: "Ctrl+Shift+I", run: () => void importData("merge") },
      { id: "c-settings", group: "Commands", label: "Settings", hint: "Ctrl+,", run: () => (settingsOpen.value = true) },
    ];
    if (selectedTaskId.value) {
      list.push({ id: "c-evidence", group: "Commands", label: "Add evidence to the open work item", hint: "Ctrl+L", run: () => (evidenceWanted.value = true) });
    }
    if (inProject) {
      for (const [t, name] of [["board", "Board"], ["list", "List"], ["modules", "Modules"], ["labels", "Labels"], ["archive", "Archive"]] as const) {
        list.push({ id: `c-tab-${t}`, group: "Commands", label: `Show ${name}`, run: () => (tab.value = t) });
      }
    }
    return list;
  }, [activeId.value]);

  const items: Item[] = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: Item[] = [];
    for (const p of results.projects) {
      out.push({ id: `p-${p.id}`, group: "Projects", label: p.name, hint: p.key, icon: <ProjectIcon project={p} />, run: () => go(p.id) });
    }
    for (const t of results.tasks) {
      const project = projects.value.find((p) => p.id === t.project_id);
      out.push({
        id: `t-${t.id}`,
        group: "Work items",
        label: t.title,
        hint: `${project?.key ?? ""}-${t.number}`,
        icon: <StatusDot status={t.status} />,
        run: () => {
          go(t.project_id, "board");
          openTask(t.id);
        },
      });
    }
    for (const m of results.modules) {
      out.push({ id: `m-${m.id}`, group: "Modules", label: m.name, run: () => go(m.project_id, "modules") });
    }
    const cmds = q ? commands.filter((c) => c.label.toLowerCase().includes(q)) : commands;
    return [...out, ...cmds];
  }, [results, query, commands]);

  useEffect(() => setIndex(0), [query]);

  const choose = (item?: Item) => {
    if (!item) return;
    close();
    item.run();
  };

  let lastGroup = "";
  return (
    <div class="overlay" onMouseDown={close}>
      <div class="palette" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          placeholder="Search work items, projects, modules — or run a command"
          value={query}
          onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
            else if (e.key === "ArrowDown") {
              e.preventDefault();
              setIndex((i) => Math.min(i + 1, items.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setIndex((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter") choose(items[index]);
          }}
        />
        <div class="palette-list">
          {items.map((item, i) => {
            const header = item.group !== lastGroup ? <div class="group">{item.group}</div> : null;
            lastGroup = item.group;
            return (
              <div key={item.id}>
                {header}
                <div
                  class={`palette-item ${i === index ? "on" : ""}`}
                  onMouseMove={() => setIndex(i)}
                  onClick={() => choose(item)}
                  ref={(el) => {
                    if (el && i === index) el.scrollIntoView({ block: "nearest" });
                  }}
                >
                  <span class="pi-icon">{item.icon}</span>
                  <span class="pi-label">{item.label}</span>
                  {item.hint && <span class="pi-hint">{item.hint}</span>}
                </div>
              </div>
            );
          })}
          {items.length === 0 && <div class="empty small">Nothing found.</div>}
        </div>
      </div>
    </div>
  );
}
