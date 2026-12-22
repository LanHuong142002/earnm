export type CalendarFeedState = { on: boolean; createdAt: string | null };
export type CreatedCalendarFeed = { path: string; createdAt: string };

/** The three ways to subscribe to a feed: the plain URL, Apple's webcal:// and Google's add-by-URL page. */
export function calendarFeedLinks(apiUrl: string, path: string): { https: string; webcal: string; google: string } {
  const https = `${apiUrl.replace(/\/+$/, "")}${path}`;
  const webcal = https.replace(/^https?:\/\//, "webcal://");
  return { https, webcal, google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}` };
}

export function parseCalendarFeedState(value: unknown): CalendarFeedState | null {
  if (typeof value !== "object" || value === null) return null;
  const { on, createdAt } = value as Record<string, unknown>;
  if (typeof on !== "boolean") return null;
  if (createdAt !== null && typeof createdAt !== "string") return null;
  return { on, createdAt };
}

export function parseCreatedCalendarFeed(value: unknown): CreatedCalendarFeed | null {
  if (typeof value !== "object" || value === null) return null;
  const { path, createdAt } = value as Record<string, unknown>;
  if (typeof path !== "string" || typeof createdAt !== "string") return null;
  return { path, createdAt };
}
