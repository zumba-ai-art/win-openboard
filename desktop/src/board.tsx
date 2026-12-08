import { Fragment } from "preact";
import { useRef, useState } from "preact/hooks";
import { call } from "./api";
import type { Lane, Task } from "./api";
import { DueChip, KindIcon, LinkChips, PriorityBars, StatusDot, TaskLabels } from "./parts";
import {
  attempt,
  createTask,
  labels,
  lanes,
  modules,
  moveTask,
  openTask,
  reloadProjectData,
  selectedTaskId,
  setStatus,
  showDone,
  taskCode,
  tasks,
  tasksByLane,
} from "./state";
import { STATUS_LABEL } from "./util";

const DRAG_TYPE = "application/x-openboard-task";

function Card({ task }: { task: Task }) {
  const module = modules.value.find((m) => m.id === task.module_id);
  return (
    <div
      class={`card ${selectedTaskId.value === task.id ? "selected" : ""} ${task.status === "done" ? "is-done" : ""}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer!.setData(DRAG_TYPE, task.id);
        e.dataTransfer!.effectAllowed = "move";
        (e.currentTarget as HTMLElement).classList.add("dragging");
      }}
      onDragEnd={(e) => (e.currentTarget as HTMLElement).classList.remove("dragging")}
      onClick={() => openTask(selectedTaskId.value === task.id ? null : task.id)}
      data-task={task.id}
    >
      <div class="card-top">
        <span class="code">{taskCode(task)}</span>
        <PriorityBars priority={task.priority} />
      </div>
      <div class="card-title">{task.title}</div>
      <div class="card-meta">
        <KindIcon kind={task.kind} />
        <LinkChips task={task} tasks={tasks.value} />
        {task.due_date && <DueChip date={task.due_date} done={task.status === "done"} />}
        {module && <span class="chip muted">{module.name}</span>}
        <TaskLabels task={task} labels={labels.value} />
      </div>
    </div>
  );
}

function AddTask({ lane }: { lane: Lane }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const submit = async () => {
    const t = title.trim();
    if (!t) return setOpen(false);
    setTitle("");
    await createTask(lane.id, t);
  };
  if (!open)
    return (
      <button class="add-task" onClick={() => setOpen(true)}>
        + Add work item
      </button>
    );
  return (
    <input
      class="add-input"
      autofocus
      placeholder="Title, then Enter"
      value={title}
      onInput={(e) => setTitle((e.target as HTMLInputElement).value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") void submit();
        if (e.key === "Escape") {
          setTitle("");
          setOpen(false);
        }
      }}
      onBlur={() => void submit()}
    />
  );
}

function LaneColumn({ lane }: { lane: Lane }) {
  const [over, setOver] = useState<number | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const [renaming, setRenaming] = useState(false);
  const items = tasksByLane(lane.id);

  const indexAt = (clientY: number) => {
    const cards = Array.from(body.current?.querySelectorAll<HTMLElement>(".card:not(.dragging)") ?? []);
    let index = 0;
    for (const el of cards) {
      const r = el.getBoundingClientRect();
      if (clientY > r.top + r.height / 2) index++;
    }
    return index;
  };

  return (
    <section
      class={`lane ${over !== null ? "over" : ""}`}
      onDragOver={(e) => {
        if (!e.dataTransfer?.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        setOver(indexAt(e.clientY));
      }}
      onDragLeave={(e) => {
        if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setOver(null);
      }}
      onDrop={(e) => {
        const id = e.dataTransfer?.getData(DRAG_TYPE);
        const index = indexAt(e.clientY);
        setOver(null);
        if (id) void moveTask(id, lane.id, index);
      }}
    >
      <header class="lane-head">
        <StatusDot status={lane.status} />
        {renaming ? (
          <input
            class="rename"
            autofocus
            value={lane.name}
            onKeyDown={async (e) => {
              if (e.key === "Escape") setRenaming(false);
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
            onBlur={async (e) => {
              const name = (e.target as HTMLInputElement).value.trim();
              setRenaming(false);
              if (name && name !== lane.name) {
                await attempt(() => call("rename_lane", { id: lane.id, name }));
                await reloadProjectData();
              }
            }}
          />
        ) : (
          <h3 onDblClick={() => lane.status !== "backlog" && setRenaming(true)} title="Double-click to rename">
            {lane.name}
          </h3>
        )}
        <span class="count">{items.length}</span>
      </header>
      <div class="lane-body" ref={body}>
        {items.map((t, i) => (
          <Fragment key={t.id}>
            {over === i && <div class="drop-line" />}
            <Card task={t} />
          </Fragment>
        ))}
        {over !== null && over >= items.length && <div class="drop-line" />}
      </div>
      <AddTask lane={lane} />
    </section>
  );
}

export function Board() {
  const visible = lanes.value.filter((l) => showDone.value || l.status !== "done");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const addLane = async () => {
    const n = name.trim();
    setAdding(false);
    setName("");
    const project = lanes.value[0]?.project_id;
    if (!n || !project) return;
    await attempt(() => call("create_lane", { project_id: project, name: n, status: "doing" }));
    await reloadProjectData();
  };
  return (
    <div class="board">
      {visible.map((l) => (
        <LaneColumn key={l.id} lane={l} />
      ))}
      <div class="lane ghost">
        {adding ? (
          <input
            class="add-input"
            autofocus
            placeholder="Lane name (In Progress)"
            value={name}
            onInput={(e) => setName((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void addLane();
              if (e.key === "Escape") setAdding(false);
            }}
            onBlur={() => void addLane()}
          />
        ) : (
          <button class="add-task" onClick={() => setAdding(true)}>
            + Add lane
          </button>
        )}
      </div>
    </div>
  );
}

export function TaskList() {
  const all = tasks.value
    .filter((t) => showDone.value || t.status !== "done")
    .sort((a, b) => {
      const la = lanes.value.findIndex((l) => l.id === a.lane_id);
      const lb = lanes.value.findIndex((l) => l.id === b.lane_id);
      return la - lb || a.sort_order - b.sort_order;
    });
  return (
    <div class="list">
      {lanes.value
        .filter((l) => showDone.value || l.status !== "done")
        .map((lane) => {
          const rows = all.filter((t) => t.lane_id === lane.id);
          return (
            <div key={lane.id} class="list-group">
              <div class="list-head">
                <StatusDot status={lane.status} />
                <span>{lane.name}</span>
                <span class="count">{rows.length}</span>
              </div>
              {rows.map((t) => (
                <div
                  key={t.id}
                  class={`row ${selectedTaskId.value === t.id ? "selected" : ""}`}
                  onClick={() => openTask(selectedTaskId.value === t.id ? null : t.id)}
                >
                  <button
                    class="status-btn"
                    title={t.status === "done" ? "Reopen" : "Mark done"}
                    onClick={(e) => {
                      e.stopPropagation();
                      void setStatus(t.id, t.status === "done" ? "todo" : "done");
                    }}
                  >
                    <StatusDot status={t.status} />
                  </button>
                  <span class="code">{taskCode(t)}</span>
                  <KindIcon kind={t.kind} />
                  <span class={`row-title ${t.status === "done" ? "is-done" : ""}`}>{t.title}</span>
                  <LinkChips task={t} tasks={tasks.value} />
                  <TaskLabels task={t} labels={labels.value} />
                  {t.due_date && <DueChip date={t.due_date} done={t.status === "done"} />}
                  <PriorityBars priority={t.priority} />
                </div>
              ))}
              {rows.length === 0 && <div class="row none">{STATUS_LABEL[lane.status]} is empty</div>}
            </div>
          );
        })}
    </div>
  );
}
