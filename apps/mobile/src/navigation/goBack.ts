import type { Href, useRouter } from "expo-router";

/** Back one screen, or to `fallbackHref` when there is no history (a reload, or a URL opened directly). */
export function goBack(router: Pick<ReturnType<typeof useRouter>, "back" | "canGoBack" | "replace">, fallbackHref: Href): void {
  if (router.canGoBack()) router.back();
  else router.replace(fallbackHref);
}

/** The screen above a home-stack route such as "projects/[id]/tasks/new"; null for the home screen. */
export function parentHref(routeName: string, params: object | undefined): Href | null {
  const segments = routeName.split("/").filter((s) => s !== "index");
  if (segments.length === 0) return null;
  segments.pop();
  // "reminders" is only a folder, with no screen of its own.
  if (segments.at(-1) === "reminders") segments.pop();

  const values = (params ?? {}) as Record<string, unknown>;
  const used: Record<string, string> = {};
  for (const segment of segments) {
    const key = /^\[(.+)\]$/.exec(segment)?.[1];
    if (key === undefined) continue;
    const value = values[key];
    if (typeof value !== "string") return "/";
    used[key] = value;
  }
  const pathname = `/${segments.join("/")}`;
  return (Object.keys(used).length === 0 ? pathname : { pathname, params: used }) as Href;
}
