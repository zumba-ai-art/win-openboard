import { useEffect, useRef, useState } from "preact/hooks";
import type { Change, Kind, Priority, Task } from "./api";
import { KINDS, PRIORITIES } from "./api";
import { StatusDot } from "./parts";
import {
  addEvidence,
  archiveTask,
  archived,
  deleteTask,
  evidenceWanted,
  historyOf,
  labels,
  lanes,
  modules,
  moveTask,
  openTask,
  removeEvidence,
  saveTask,
  selectedTask,
  setBlockers,
  setLabels,
  setParent,
  taskCode,
  tasks,
  useEvidence,
} from "./state";
import { PRIORITY_LABEL, STATUS_LABEL, evidenceLabel, isWebLink, renderMarkdown, timeLabel } from "./util";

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

/** One kind of link: the items on it, each open or remove, and a picker to add another. */
function LinkField({
  label,
  linked,
  choices,
  add,
  remove,
}: {
  label: string;
  linked: Task[];
  choices: Task[];
  add: (id: string) => void;
  remove: (task: Task) => void;
}) {
  return (
    <div class="field stack">
      <span class="field-label">{label}</span>
      <div class="link-list">
        {linked.map((t) => (
          <div key={t.id} class="link-item">
            <StatusDot status={t.status} />
            <button
              class="link-open"
              title={t.archived_at ? `${t.title} (archived)` : t.title}
              disabled={t.archived_at !== null}
              onClick={() => openTask(t.id)}
            >
              <span class="code">{taskCode(t)}</span> {t.title}
              {t.archived_at !== null && " (archived)"}
            </button>
            <button class="icon-btn" title={`Remove ${taskCode(t)}`} onClick={() => remove(t)}>
              ✕
            </button>
          </div>
        ))}
        <select
          class="link-add"
          aria-label={`Add to ${label}`}
          value=""
          onChange={(e) => {
            const picker = e.target as HTMLSelectElement;
            const id = picker.value;
            picker.value = "";
            if (id) add(id);
          }}
        >
          <option value="">{label === "Parent" && linked.length ? "Change…" : "Add…"}</option>
          {choices.map((t) => (
            <option key={t.id} value={t.id}>
              {taskCode(t)} · {t.title}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/** Parent, sub-items, and both directions of blocking. The core refuses loops and says why. */
function Links({ task }: { task: Task }) {
  const all = [...tasks.value, ...archived.value].sort((a, b) => a.number - b.number);
  const parent = all.filter((t) => t.id === task.parent_id);
  const children = all.filter((t) => t.parent_id === task.id);
  const blockers = all.filter((t) => task.blocker_ids.includes(t.id));
  const blocks = all.filter((t) => t.blocker_ids.includes(task.id));
  const others = (linked: Task[]) => all.filter((t) => t.id !== task.id && !t.archived_at && !linked.includes(t));
  return (
    <div class="props">
      <LinkField
        label="Parent"
        linked={parent}
        choices={others(parent)}
        add={(id) => void setParent(task.id, id)}
        remove={() => void setParent(task.id, null)}
      />
      <LinkField
        label="Sub-items"
        linked={children}
        choices={others(children)}
        add={(id) => void setParent(id, task.id)}
        remove={(t) => void setParent(t.id, null)}
      />
      <LinkField
        label="Blocked by"
        linked={blockers}
        choices={others(blockers)}
        add={(id) => void setBlockers(task.id, [...task.blocker_ids, id])}
        remove={(t) => void setBlockers(task.id, task.blocker_ids.filter((id) => id !== t.id))}
      />
      <LinkField
        label="Blocks"
        linked={blocks}
        choices={others(blocks)}
        add={(id) => void setBlockers(id, [...(all.find((t) => t.id === id)?.blocker_ids ?? []), task.id])}
        remove={(t) => void setBlockers(t.id, t.blocker_ids.filter((id) => id !== task.id))}
      />
    </div>
  );
}

/** Links and file paths that show the work was done, and the box Ctrl+L jumps to. */
function Evidence({ task }: { task: Task }) {
  const [entry, setEntry] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const wanted = evidenceWanted.value;
  useEffect(() => {
    if (!wanted) return;
    box.current?.scrollIntoView({ block: "center" });
    box.current?.focus();
    evidenceWanted.value = false;
  }, [wanted]);
  const add = async () => {
    const target = entry.trim();
    if (target && (await addEvidence(task.id, target))) setEntry("");
  };
  return (
    <div class="props">
      <div class="field stack">
        <span class="field-label">Evidence</span>
        <div class="link-list">
          {task.evidence.map((target) => (
            <div key={target} class="link-item">
              <button
                class="link-open"
                title={isWebLink(target) ? `Open ${target}` : `Copy ${target}`}
                onClick={() => void useEvidence(target)}
              >
                <span class="code">{isWebLink(target) ? "↗" : "⧉"}</span> {evidenceLabel(target)}
              </button>
              <button class="icon-btn" title="Remove" onClick={() => void removeEvidence(task.id, target)}>
                ✕
              </button>
            </div>
          ))}
          <input
            ref={box}
            class="evidence-add"
            aria-label="Add evidence"
            placeholder="Link or file path (Ctrl+L)"
            value={entry}
            onInput={(e) => setEntry((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void add();
              if (e.key === "Escape") {
                // Leave the box, not the whole panel.
                e.stopPropagation();
                (e.target as HTMLInputElement).blur();
              }
            }}
          />
        </div>
      </div>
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
  }, [task.id, task.title, task.notes, task.status, task.priority, task.due_date, task.kind, task.module_id, task.label_ids.join(), task.parent_id, task.blocker_ids.join(), task.evidence.join("\n")]);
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
  // The evidence box is on Details.
  useEffect(() => {
    if (evidenceWanted.value) setPanelTab("details");
  }, [evidenceWanted.value]);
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
          <Links task={task} />
          <Evidence task={task} />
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
