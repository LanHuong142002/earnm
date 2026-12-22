export type Language = "vi" | "en";

const MAX_COMMENT_LINE_LENGTH = 100;

const WEEKDAYS: Record<Language, string[]> = {
  vi: ["CN", "T2", "T3", "T4", "T5", "T6", "T7"],
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
};
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** `T6, 14/11 · 14:30` (vi) or `Fri, 14 Nov · 14:30` (en); the time is left out when there is none. */
function formatDue(dueDate: Date, dueTime: string | null, lang: Language): string {
  const d = dueDate.getUTCDate();
  const m = dueDate.getUTCMonth();
  const weekday = WEEKDAYS[lang][dueDate.getUTCDay()];
  const day = lang === "vi" ? `${d}/${m + 1}` : `${d} ${MONTHS_EN[m]}`;
  const base = `${weekday}, ${day}`;
  return dueTime === null ? base : `${base} · ${dueTime}`;
}

function cut(line: string): string {
  const chars = Array.from(line.replace(/\s+/g, " ").trim());
  return chars.length <= MAX_COMMENT_LINE_LENGTH ? chars.join("") : `${chars.slice(0, MAX_COMMENT_LINE_LENGTH - 1).join("")}…`;
}

/** One "Nhắc kèm" comment as a line of a reminder's body: `author: text`, collapsed and cut to 100 characters. */
export function commentLine(c: { author: string | null; text: string }): string {
  return cut(c.author ? `${c.author}: ${c.text}` : c.text);
}

/** The body of a reminder push, the same for phones and browsers: due date and project name, then the comment lines. */
export function reminderBody(
  lang: Language,
  task: { dueDate: Date | null; dueTime: string | null; project: { name: string } },
  commentLines: string[],
): string {
  const head = task.dueDate ? `${formatDue(task.dueDate, task.dueTime, lang)} · ${task.project.name}` : task.project.name;
  return [head, ...commentLines].join("\n");
}
