import type { Priority, Project, Status } from "./api";

/** The eight project color tokens the core hands out, as hex. */
export const COLORS: Record<string, string> = {
  indigo: "#5b5bd6",
  blue: "#2f80ed",
  teal: "#14a8a0",
  green: "#2fa84f",
  orange: "#f2994a",
  pink: "#e8559b",
  purple: "#9b51e0",
  red: "#e5484d",
};
export const colorOf = (token: string) => COLORS[token] ?? (token.startsWith("#") ? token : COLORS.indigo);

export const STATUS_LABEL: Record<Status, string> = {
  backlog: "Backlog",
  todo: "To Do",
  doing: "In Progress",
  done: "Done",
};
export const STATUS_COLOR: Record<Status, string> = {
  backlog: "#8b8d98",
  todo: "#8b8d98",
  doing: "#f2b84b",
  done: "#2fa84f",
};
export const PRIORITY_LABEL: Record<Priority, string> = {
  none: "No priority",
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};
export const PRIORITY_BARS: Record<Priority, number> = { none: 0, low: 1, medium: 2, high: 3, urgent: 4 };
export const KIND_GLYPH: Record<string, string> = { task: "◻", bug: "●", feature: "✦", improvement: "↗" };
export const KIND_COLOR: Record<string, string> = {
  task: "#8b8d98",
  bug: "#e5484d",
  feature: "#9b51e0",
  improvement: "#2f80ed",
};

/** SF Symbol names (the macOS app's icons) mapped to something Windows can draw. */
const SYMBOLS: Record<string, string> = {
  folder: "📁",
  "folder.fill": "📁",
  star: "★",
  "star.fill": "★",
  heart: "♥",
  "heart.fill": "♥",
  house: "⌂",
  "house.fill": "⌂",
  bolt: "⚡",
  "bolt.fill": "⚡",
  flag: "⚑",
  "flag.fill": "⚑",
  book: "📖",
  "book.fill": "📖",
  briefcase: "💼",
  "briefcase.fill": "💼",
  cart: "🛒",
  "cart.fill": "🛒",
  gamecontroller: "🎮",
  "gamecontroller.fill": "🎮",
  globe: "🌐",
  hammer: "🔨",
  "hammer.fill": "🔨",
  leaf: "🍃",
  "leaf.fill": "🍃",
  lightbulb: "💡",
  "lightbulb.fill": "💡",
  music: "♪",
  "music.note": "♪",
  paintbrush: "🖌",
  "paintbrush.fill": "🖌",
  person: "👤",
  "person.fill": "👤",
  rocket: "🚀",
  "paperplane.fill": "✈",
  paperplane: "✈",
  camera: "📷",
  "camera.fill": "📷",
  airplane: "✈",
};

/** What to show for a project's icon: an emoji as it is, a known symbol name as a glyph, else its first letter. */
export function iconGlyph(project: Pick<Project, "icon" | "name">): string {
  const icon = project.icon;
  if (!icon) return "•";
  if (/[^\x00-\x7f]/.test(icon)) return icon;
  return SYMBOLS[icon] ?? (project.name.trim()[0]?.toUpperCase() || "•");
}

export function themeGradient(project: Project | undefined): string {
  if (!project) return "";
  const picked = project.theme_colors.length ? project.theme_colors : [colorOf(project.color)];
  const stops = picked.length === 1 ? [picked[0], picked[0]] : picked;
  return `linear-gradient(135deg, ${stops.join(", ")})`;
}

export function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function addDaysISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function dueLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function timeLabel(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** A small, safe Markdown renderer for notes: headings, lists, checklists, quotes, code, bold, italic, links. */
export function renderMarkdown(source: string): string {
  const inline = (raw: string) => {
    let s = escapeHtml(raw);
    s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
    s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
    return s;
  };
  const out: string[] = [];
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  let list: "ul" | "ol" | null = null;
  let code: string[] | null = null;
  const closeList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      if (code) {
        out.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
        code = null;
      } else {
        closeList();
        code = [];
      }
      continue;
    }
    if (code) {
      code.push(line);
      continue;
    }
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^(#{1,4})\s+(.*)$/))) {
      closeList();
      out.push(`<h${m[1].length + 1}>${inline(m[2])}</h${m[1].length + 1}>`);
    } else if ((m = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/))) {
      if (list !== "ul") {
        closeList();
        out.push('<ul class="checks">');
        list = "ul";
      }
      const done = m[1] !== " ";
      out.push(`<li class="${done ? "done" : ""}"><span class="box">${done ? "✓" : ""}</span>${inline(m[2])}</li>`);
    } else if ((m = line.match(/^\s*[-*]\s+(.*)$/))) {
      if (list !== "ul") {
        closeList();
        out.push("<ul>");
        list = "ul";
      }
      out.push(`<li>${inline(m[1])}</li>`);
    } else if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) {
      if (list !== "ol") {
        closeList();
        out.push("<ol>");
        list = "ol";
      }
      out.push(`<li>${inline(m[1])}</li>`);
    } else if ((m = line.match(/^>\s?(.*)$/))) {
      closeList();
      out.push(`<blockquote>${inline(m[1])}</blockquote>`);
    } else if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      closeList();
      out.push("<hr>");
    } else if (line.trim() === "") {
      closeList();
    } else {
      closeList();
      out.push(`<p>${inline(line)}</p>`);
    }
  }
  if (code) out.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
  closeList();
  return out.join("\n");
}

/** Matches the core's rule (`evidence.rs`), which has the last word when a link is opened. */
export const isWebLink = (target: string) => /^https?:\/\/[^\s"/?#][^\s"]*$/i.test(target);

/** A GitHub pull request reads as `repo#46`; anything else as itself. */
export function evidenceLabel(target: string) {
  const pull = /^https?:\/\/(?:www\.)?github\.com\/[^/\s]+\/([^/\s]+)\/pull\/(\d+)(?:[/?#]|$)/i.exec(target);
  return pull ? `${pull[1]}#${pull[2]}` : target;
}
