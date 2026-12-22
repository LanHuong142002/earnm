/** Push services accept about 4 KB; the payload stays under 3 KB. */
export const MAX_PAYLOAD_BYTES = 3072;
const MAX_TITLE_CHARS = 120;

function nonEmpty(v: unknown): v is string {
  return typeof v === "string" && v.length > 0;
}

const id = encodeURIComponent;

/**
 * The page a tap on the notification opens: the same routes as the app's own tap handling
 * (`tapTarget` / `tapDestination` in apps/mobile), so the service worker needs no app code.
 * Data that is not understood opens the project list.
 */
export function webUrl(data: unknown): string {
  const d = data as { kind?: unknown; projectId?: unknown; taskId?: unknown; target?: unknown } | null | undefined;
  if (!nonEmpty(d?.projectId)) return "/projects";
  const base = `/projects/${id(d.projectId)}`;
  if (d.kind === "activity") {
    const t = d.target as { type?: unknown; taskId?: unknown; ideaId?: unknown } | null | undefined;
    if (t?.type === "task") return nonEmpty(t.taskId) ? `${base}/tasks/${id(t.taskId)}` : "/projects";
    if (t?.type === "idea") return nonEmpty(t.ideaId) ? `${base}/ideas/${id(t.ideaId)}` : "/projects";
    if (t?.type === "members") return `${base}/members`;
    if (t?.type === "project") return base;
    return "/projects";
  }
  return nonEmpty(d.taskId) ? `${base}/tasks/${id(d.taskId)}` : "/projects";
}

const size = (v: unknown) => Buffer.byteLength(JSON.stringify(v), "utf8");

/** At most `max` characters of `text`, ending in an ellipsis when cut; never splits a surrogate pair. */
function cutChars(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("")}…`;
}

/**
 * The JSON the service worker shows: `{ title, body, data, url }`, at most 3 KB. When it is too
 * big the body is cut (with an ellipsis) first; the title is only cut when it is extremely long.
 * A list of event ids in `data` is dropped if the data alone does not fit.
 */
export function buildWebPayload(input: { title: string; body: string; data: Record<string, unknown> }): string {
  const title = cutChars(input.title, MAX_TITLE_CHARS);
  let data = input.data;
  const url = webUrl(data);
  const make = (body: string) => ({ title, body, data, url });

  if (size(make("")) > MAX_PAYLOAD_BYTES && "eventIds" in data) {
    const { eventIds: _dropped, ...rest } = data;
    data = rest;
  }
  if (size(make(input.body)) <= MAX_PAYLOAD_BYTES) return JSON.stringify(make(input.body));

  // Binary search for the longest body that fits.
  const chars = Array.from(input.body);
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (size(make(`${chars.slice(0, mid - 1).join("")}…`)) <= MAX_PAYLOAD_BYTES) lo = mid;
    else hi = mid - 1;
  }
  return JSON.stringify(make(lo === 0 ? "" : `${chars.slice(0, lo - 1).join("")}…`));
}
