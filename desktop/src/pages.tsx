import { useState } from "preact/hooks";
import { call } from "./api";
import type { Label, Module } from "./api";
import { DueChip, Empty, KindIcon, PriorityBars, ProjectIcon, StatusDot } from "./parts";
import {
  activeProject,
  allTasks,
  archived,
  attempt,
  goTo,
  labels,
  modules,
  openTask,
  projects,
  reloadProjectData,
  restoreTask,
  selectedTaskId,
  tab,
  tasks,
  taskCode,
} from "./state";
import { COLORS, addDaysISO, colorOf, todayISO } from "./util";

export function Home() {
  const today = todayISO();
  const week = addDaysISO(7);
  const open = allTasks.value.filter((t) => t.status !== "done");
  const overdue = open.filter((t) => t.due_date && t.due_date < today);
  const soon = open.filter((t) => t.due_date && t.due_date >= today && t.due_date <= week);
  const doing = open.filter((t) => t.status === "doing");

  const section = (title: string, rows: typeof open, hint: string) => (
    <section class="home-card">
      <h2>
        {title} <span class="count">{rows.length}</span>
      </h2>
      {rows.length === 0 && <p class="muted">{hint}</p>}
      {rows.map((t) => {
        const p = projects.value.find((x) => x.id === t.project_id);
        return (
          <div
            key={t.id}
            class="row"
            onClick={() => {
              goTo(t.project_id);
              tab.value = "board";
              openTask(t.id);
            }}
          >
            <StatusDot status={t.status} />
            <span class="code">{p ? `${p.key}-${t.number}` : t.number}</span>
            <KindIcon kind={t.kind} />
            <span class="row-title">{t.title}</span>
            {t.due_date && <DueChip date={t.due_date} />}
            <PriorityBars priority={t.priority} />
          </div>
        );
      })}
    </section>
  );

  if (projects.value.length === 0)
    return <Empty title="Welcome to OpenBoard" hint="Create a project with the + in the sidebar, or import data with Ctrl+Shift+I." />;

  return (
    <div class="home">
      <h1>Home</h1>
      <div class="home-grid">
        {section("Overdue", overdue, "Nothing is overdue.")}
        {section("Due this week", soon, "Nothing due in the next 7 days.")}
        {section("In progress", doing, "Nothing in progress.")}
      </div>
      <h2 class="spaced">Projects</h2>
      <div class="project-cards">
        {projects.value.map((p) => {
          const mine = allTasks.value.filter((t) => t.project_id === p.id);
          const done = mine.filter((t) => t.status === "done").length;
          const pct = mine.length ? Math.round((done / mine.length) * 100) : 0;
          return (
            <button key={p.id} class="project-card" onClick={() => goTo(p.id)}>
              <ProjectIcon project={p} size={28} />
              <strong>{p.name}</strong>
              <span class="muted">
                {done} of {mine.length} done
              </span>
              <span class="bar">
                <i style={{ width: `${pct}%`, background: colorOf(p.color) }} />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function Modules() {
  const [name, setName] = useState("");
  const project = activeProject.value;
  const add = async () => {
    const n = name.trim();
    if (!n || !project) return;
    setName("");
    await attempt(() => call("create_module", { project_id: project.id, name: n, description: "" }));
    await reloadProjectData();
  };
  return (
    <div class="simple-page">
      <div class="add-line">
        <input placeholder="New module (like an epic)" value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} onKeyDown={(e) => e.key === "Enter" && void add()} />
        <button class="btn" onClick={() => void add()}>
          Add
        </button>
      </div>
      {modules.value.length === 0 && <Empty title="No modules" hint="A module groups work items, like an epic." />}
      {modules.value.map((m) => (
        <ModuleRow key={m.id} module={m} />
      ))}
    </div>
  );
}

function ModuleRow({ module }: { module: Module }) {
  const mine = tasks.value.filter((t) => t.module_id === module.id);
  const done = mine.filter((t) => t.status === "done").length;
  const pct = mine.length ? Math.round((done / mine.length) * 100) : 0;
  const [name, setName] = useState(module.name);
  return (
    <div class="module">
      <div class="module-head">
        <input
          class="inline"
          value={name}
          onInput={(e) => setName((e.target as HTMLInputElement).value)}
          onBlur={async () => {
            if (name.trim() && name !== module.name) {
              await attempt(() => call("update_module", { module: { ...module, name: name.trim() } }));
              await reloadProjectData();
            }
          }}
        />
        <span class="muted">
          {done}/{mine.length}
        </span>
        <button
          class="icon-btn"
          title="Delete module"
          onClick={async () => {
            await attempt(() => call("delete_module", { id: module.id }));
            await reloadProjectData();
          }}
        >
          ✕
        </button>
      </div>
      <span class="bar">
        <i style={{ width: `${pct}%` }} />
      </span>
      {mine.slice(0, 6).map((t) => (
        <div key={t.id} class="row" onClick={() => { tab.value = "board"; openTask(t.id); }}>
          <StatusDot status={t.status} />
          <span class="code">{taskCode(t)}</span>
          <span class="row-title">{t.title}</span>
        </div>
      ))}
    </div>
  );
}

export function Labels() {
  const [name, setName] = useState("");
  const [color, setColor] = useState("blue");
  const project = activeProject.value;
  const add = async () => {
    const n = name.trim();
    if (!n || !project) return;
    setName("");
    await attempt(() => call("create_label", { project_id: project.id, name: n, color }));
    await reloadProjectData();
  };
  return (
    <div class="simple-page">
      <div class="add-line">
        <input placeholder="New label" value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} onKeyDown={(e) => e.key === "Enter" && void add()} />
        <select value={color} onChange={(e) => setColor((e.target as HTMLSelectElement).value)}>
          {Object.keys(COLORS).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <button class="btn" onClick={() => void add()}>
          Add
        </button>
      </div>
      {labels.value.length === 0 && <Empty title="No labels" hint="Labels color-code work items." />}
      {labels.value.map((l) => (
        <LabelRow key={l.id} label={l} />
      ))}
    </div>
  );
}

function LabelRow({ label }: { label: Label }) {
  const uses = tasks.value.filter((t) => t.label_ids.includes(label.id)).length;
  const [name, setName] = useState(label.name);
  return (
    <div class="module">
      <div class="module-head">
        <span class="swatch" style={{ background: colorOf(label.color) }} />
        <input
          class="inline"
          value={name}
          onInput={(e) => setName((e.target as HTMLInputElement).value)}
          onBlur={async () => {
            if (name.trim() && name !== label.name) {
              await attempt(() => call("update_label", { label: { ...label, name: name.trim() } }));
              await reloadProjectData();
            }
          }}
        />
        <select
          value={label.color}
          onChange={async (e) => {
            await attempt(() => call("update_label", { label: { ...label, color: (e.target as HTMLSelectElement).value } }));
            await reloadProjectData();
          }}
        >
          {Object.keys(COLORS).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <span class="muted">{uses} used</span>
        <button
          class="icon-btn"
          title="Delete label"
          onClick={async () => {
            await attempt(() => call("delete_label", { id: label.id }));
            await reloadProjectData();
          }}
        >
          ✕
        </button>
      </div>
    </div>
  );
}

export function Archive() {
  if (archived.value.length === 0) return <Empty title="Nothing archived" hint="Archived work items leave the board and search, and keep their history." />;
  return (
    <div class="simple-page">
      {archived.value.map((t) => (
        <div key={t.id} class={`row ${selectedTaskId.value === t.id ? "selected" : ""}`}>
          <span class="code">{taskCode(t)}</span>
          <span class="row-title">{t.title}</span>
          <button class="btn" onClick={() => void restoreTask(t.id)}>
            Restore
          </button>
        </div>
      ))}
    </div>
  );
}
