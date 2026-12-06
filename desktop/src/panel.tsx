import { useEffect, useRef, useState } from "preact/hooks";
import type { Change, Kind, Priority, Task } from "./api";
import { KINDS, PRIORITIES } from "./api";
import { StatusDot } from "./parts";
import {
  archiveTask,
  deleteTask,
  historyOf,
  labels,
  lanes,
  modules,
  moveTask,
  openTask,
  saveTask,
  selectedTask,
  setLabels,
  taskCode,
} from "./state";
import { PRIORITY_LABEL, STATUS_LABEL, renderMarkdown, timeLabel } from "./util";

/** Title and notes save after a pause, on Enter or blur; everything else saves at once. */
function useDraft(task: Task) {
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes);
  const latest = useRef(task);
  latest.current = task;
  const dirty = title !== task.title || notes !== task.notes;
  const draft = useRef({ title, notes });
  draft.current = { title, notes };

  useEffect(() => {
    setTitle(task.title);
    setNotes(task.notes);
  }, [task.id, task.title, task.notes]);

  const flush = async () => {
    const { title: t, notes: n } = draft.current;
    const base = latest.current;
    if (t === base.title && n === base.notes) return;
    if (!t.trim()) return setTitle(base.title);
    await saveTask({ ...base, title: t.trim(), notes: n });
  };

  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(() => void flush(), 2000);
    return () => clearTimeout(timer);
  }, [title, notes]);

  // Leaving the task (or closing the panel) saves what is pending.
  useEffect(() => () => void flush(), [task.id]);
  return { title, setTitle, notes, setNotes, dirty, flush };
}

function Field({ label, children }: { label: string; children: preact.ComponentChildren }) {
  return (
    <div class="field">
      <span class="field-label">{label}</span>
      <div class="field-value">{children}</div>
    </div>
  );
}

function History({ task }: { task: Task }) {
  const [changes, setChanges] = useState<Change[]>([]);
  useEffect(() => {
    let alive = true;
    historyOf(task.id).then((c) => alive && setChanges(c));
    return () => {
      alive = false;
    };
  }, [task.id, task.title, task.notes, task.status, task.priority, task.due_date, task.kind, task.module_id, task.label_ids.join()]);
  if (!changes.length) return <p class="muted pad">No changes yet.</p>;
  return (
    <ul class="history">
      {[...changes].sort((a, b) => b.at - a.at).map((c, i) => (
        <li key={i}>
          <span class="when">{timeLabel(c.at)}</span>
          <span class="what">
            {c.field === "created" ? (
              <>Created in <b>{c.new_value}</b></>
            ) : (
              <>
                <b>{c.field}</b>
                {c.old_value && <> <s>{c.old_value.length > 60 ? c.old_value.slice(0, 60) + "…" : c.old_value}</s></>}
                {c.new_value && <> → {c.new_value.length > 60 ? c.new_value.slice(0, 60) + "…" : c.new_value}</>}
              </>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function TaskPanel() {
  const task = selectedTask.value;
  const [panelTab, setPanelTab] = useState<"details" | "history">("details");
  const [editing, setEditing] = useState(false);
  if (!task) return null;
  return <PanelBody key={task.id} task={task} panelTab={panelTab} setPanelTab={setPanelTab} editing={editing} setEditing={setEditing} />;
}

function PanelBody({
  task,
  panelTab,
  setPanelTab,
  editing,
  setEditing,
}: {
  task: Task;
  panelTab: "details" | "history";
  setPanelTab: (t: "details" | "history") => void;
  editing: boolean;
  setEditing: (v: boolean) => void;
}) {
  const { title, setTitle, notes, setNotes, dirty, flush } = useDraft(task);
  const lane = lanes.value.find((l) => l.id === task.lane_id);
  const patch = (changes: Partial<Task>) => void saveTask({ ...task, ...changes });
  const [confirmDelete, setConfirmDelete] = useState(false);

  return (
    <aside class="panel">
      <div class="panel-top">
        <span class="code">{taskCode(task)}</span>
        <span class="spacer" />
        {dirty && (
          <button class="icon-btn accent" title="Save now" onClick={() => void flush()}>
            ✓
          </button>
        )}
        <button class="icon-btn" title="Archive (keeps history)" onClick={() => void archiveTask(task.id)}>
          🗄
        </button>
        <button class="icon-btn" title="Close" onClick={() => openTask(null)}>
          ✕
        </button>
      </div>
      <input
        class="panel-title"
        value={title}
        onInput={(e) => setTitle((e.target as HTMLInputElement).value)}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        onBlur={() => void flush()}
      />
      <div class="tabs small">
        <button class={panelTab === "details" ? "on" : ""} onClick={() => setPanelTab("details")}>
          Details
        </button>
        <button class={panelTab === "history" ? "on" : ""} onClick={() => setPanelTab("history")}>
          History
        </button>
      </div>
      {panelTab === "history" ? (
        <History task={task} />
      ) : (
        <div class="panel-scroll">
          <div class="props">
            <Field label="Status">
              <select
                value={task.lane_id}
                onChange={(e) => void moveTask(task.id, (e.target as HTMLSelectElement).value, 0)}
              >
                {lanes.value.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
              <StatusDot status={task.status} />
            </Field>
            <Field label="Priority">
              <select value={task.priority} onChange={(e) => patch({ priority: (e.target as HTMLSelectElement).value as Priority })}>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_LABEL[p]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Type">
              <select value={task.kind} onChange={(e) => patch({ kind: (e.target as HTMLSelectElement).value as Kind })}>
                {KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k[0].toUpperCase() + k.slice(1)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Due">
              <input
                type="date"
                value={task.due_date ?? ""}
                onChange={(e) => patch({ due_date: (e.target as HTMLInputElement).value || null })}
              />
              {task.due_date && (
                <button class="icon-btn" title="Clear date" onClick={() => patch({ due_date: null })}>
                  ✕
                </button>
              )}
            </Field>
            <Field label="Module">
              <select
                value={task.module_id ?? ""}
                onChange={(e) => patch({ module_id: (e.target as HTMLSelectElement).value || null })}
              >
                <option value="">None</option>
                {modules.value.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Labels">
              <div class="label-picks">
                {labels.value.length === 0 && <span class="muted">Add labels on the Labels tab</span>}
                {labels.value.map((l) => {
                  const on = task.label_ids.includes(l.id);
                  return (
                    <button
                      key={l.id}
                      class={`label-pick ${on ? "on" : ""}`}
                      style={{ "--c": l.color.startsWith("#") ? l.color : undefined } as never}
                      onClick={() =>
                        void setLabels(task.id, on ? task.label_ids.filter((x) => x !== l.id) : [...task.label_ids, l.id])
                      }
                    >
                      {l.name}
                    </button>
                  );
                })}
              </div>
            </Field>
          </div>
          <div class="notes-head">
            <span class="field-label">Notes</span>
            <button class="link-btn" onClick={() => setEditing(!editing)}>
              {editing ? "Preview" : "Edit"}
            </button>
          </div>
          {editing || !notes ? (
            <textarea
              class="notes"
              placeholder="Markdown: # headings, - lists, - [ ] checklists, `code`, **bold**"
              value={notes}
              onInput={(e) => setNotes((e.target as HTMLTextAreaElement).value)}
              onBlur={() => void flush()}
              rows={10}
            />
          ) : (
            <div class="md" onDblClick={() => setEditing(true)} dangerouslySetInnerHTML={{ __html: renderMarkdown(notes) }} />
          )}
          <div class="danger">
            {confirmDelete ? (
              <>
                <span>Delete for good? No undo.</span>
                <button class="btn danger-btn" onClick={() => void deleteTask(task.id)}>
                  Delete
                </button>
                <button class="btn" onClick={() => setConfirmDelete(false)}>
                  Keep
                </button>
              </>
            ) : (
              <button class="link-btn danger-link" onClick={() => setConfirmDelete(true)}>
                Delete work item…
              </button>
            )}
          </div>
          <div class="muted foot">
            {lane ? `In ${lane.name} (${STATUS_LABEL[task.status]}) · ` : ""}Created {timeLabel(task.created_at)}
          </div>
        </div>
      )}
    </aside>
  );
}
