import type { Label, Priority, Project, Status, Task } from "./api";
import {
  KIND_COLOR,
  KIND_GLYPH,
  PRIORITY_BARS,
  PRIORITY_LABEL,
  STATUS_COLOR,
  STATUS_LABEL,
  colorOf,
  dueLabel,
  iconGlyph,
  todayISO,
} from "./util";

export function PriorityBars({ priority }: { priority: Priority }) {
  const on = PRIORITY_BARS[priority];
  if (priority === "urgent") return <span class="prio urgent" title="Urgent">!</span>;
  return (
    <span class="prio" title={PRIORITY_LABEL[priority]}>
      {[1, 2, 3].map((n) => (
        <i class={n <= on ? "on" : ""} style={{ height: `${4 + n * 3}px` }} />
      ))}
    </span>
  );
}

export function StatusDot({ status }: { status: Status }) {
  const color = STATUS_COLOR[status];
  const fill = status === "done" ? 1 : status === "doing" ? 0.5 : 0;
  return (
    <svg class="status-dot" width="14" height="14" viewBox="0 0 14 14" aria-label={STATUS_LABEL[status]}>
      <circle cx="7" cy="7" r="5.5" fill="none" stroke={color} stroke-width="1.6" stroke-dasharray={status === "backlog" ? "2 2.2" : undefined} />
      {fill === 1 && <circle cx="7" cy="7" r="5.5" fill={color} />}
      {fill === 1 && <path d="M4.3 7.2l1.9 1.9 3.5-3.7" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />}
      {fill === 0.5 && <path d="M7 3.2a3.8 3.8 0 0 1 0 7.6z" fill={color} />}
    </svg>
  );
}

export function KindIcon({ kind }: { kind: string }) {
  return (
    <span class="kind" style={{ color: KIND_COLOR[kind] }} title={kind}>
      {KIND_GLYPH[kind] ?? "◻"}
    </span>
  );
}

export function Chip({ color, children }: { color?: string; children: preact.ComponentChildren }) {
  const c = color ? colorOf(color) : undefined;
  return (
    <span class="chip" style={c ? { color: c, background: `${c}22`, borderColor: `${c}55` } : undefined}>
      {children}
    </span>
  );
}

export function DueChip({ date, done }: { date: string; done?: boolean }) {
  const overdue = !done && date < todayISO();
  return <span class={`chip due ${overdue ? "overdue" : ""}`}>{dueLabel(date)}</span>;
}

export function ProjectIcon({ project, size = 22 }: { project: Project; size?: number }) {
  return (
    <span class="picon" style={{ width: size, height: size, fontSize: size * 0.62, color: colorOf(project.color) }}>
      {iconGlyph(project)}
    </span>
  );
}

export function TaskLabels({ task, labels }: { task: Task; labels: Label[] }) {
  const mine = labels.filter((l) => task.label_ids.includes(l.id));
  return (
    <>
      {mine.map((l) => (
        <Chip key={l.id} color={l.color}>
          {l.name}
        </Chip>
      ))}
    </>
  );
}

/** "Blocked" while a blocker is open, and for a parent how many of its sub-items are done. */
export function LinkChips({ task, tasks }: { task: Task; tasks: Task[] }) {
  const children = tasks.filter((t) => t.parent_id === task.id);
  const done = children.filter((t) => t.status === "done").length;
  return (
    <>
      {task.blocked && task.status !== "done" && (
        <span class="chip blocked" title="Waiting on another work item">
          Blocked
        </span>
      )}
      {children.length > 0 && (
        <span class="chip" title="Sub-items done">
          ☑ {done}/{children.length}
        </span>
      )}
    </>
  );
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div class="empty">
      <strong>{title}</strong>
      {hint && <span>{hint}</span>}
    </div>
  );
}
