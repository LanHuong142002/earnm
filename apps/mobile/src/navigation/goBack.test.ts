import { describe, expect, it, vi } from "vitest";

import { goBack, parentHref } from "./goBack";

const routerWith = (canGoBack: boolean) => ({ canGoBack: () => canGoBack, back: vi.fn(), replace: vi.fn() });

describe("goBack", () => {
  it("goes back when there is history", () => {
    const router = routerWith(true);
    goBack(router, "/");
    expect(router.back).toHaveBeenCalledOnce();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("replaces with the fallback when there is no history", () => {
    const router = routerWith(false);
    const fallback = { pathname: "/projects/[id]/tasks", params: { id: "p1" } } as const;
    goBack(router, fallback);
    expect(router.replace).toHaveBeenCalledWith(fallback);
    expect(router.back).not.toHaveBeenCalled();
  });
});

describe("parentHref", () => {
  const params = { id: "p1", taskId: "t1", ideaId: "i1", draftId: "d1", reminderId: "r1", extra: "x" };

  it("has no parent for the home screen", () => {
    expect(parentHref("index", {})).toBeNull();
    expect(parentHref("index", undefined)).toBeNull();
  });

  it.each([
    ["activity", "/"],
    ["projects/index", "/"],
    ["projects/new", "/projects"],
    ["projects/join", "/projects"],
    ["projects/[id]/index", "/projects"],
  ])("%s goes up to %s", (route, parent) => {
    expect(parentHref(route, params)).toBe(parent);
  });

  it.each([
    ["projects/[id]/edit", "/projects/[id]", { id: "p1" }],
    ["projects/[id]/members", "/projects/[id]", { id: "p1" }],
    ["projects/[id]/tasks/index", "/projects/[id]", { id: "p1" }],
    ["projects/[id]/tasks/new", "/projects/[id]/tasks", { id: "p1" }],
    ["projects/[id]/tasks/[taskId]/index", "/projects/[id]/tasks", { id: "p1" }],
    ["projects/[id]/tasks/[taskId]/edit", "/projects/[id]/tasks/[taskId]", { id: "p1", taskId: "t1" }],
    ["projects/[id]/tasks/[taskId]/reminders/new", "/projects/[id]/tasks/[taskId]", { id: "p1", taskId: "t1" }],
    ["projects/[id]/tasks/[taskId]/reminders/[reminderId]", "/projects/[id]/tasks/[taskId]", { id: "p1", taskId: "t1" }],
    ["projects/[id]/tasks/labels/index", "/projects/[id]/tasks", { id: "p1" }],
    ["projects/[id]/ideas/[ideaId]/index", "/projects/[id]/ideas", { id: "p1" }],
    ["projects/[id]/ideas/[ideaId]/edit", "/projects/[id]/ideas/[ideaId]", { id: "p1", ideaId: "i1" }],
    ["projects/[id]/drafts/[draftId]/line", "/projects/[id]/drafts/[draftId]", { id: "p1", draftId: "d1" }],
    ["projects/[id]/products/extra-costs", "/projects/[id]/products", { id: "p1" }],
  ])("%s goes up to %s", (route, pathname, expected) => {
    expect(parentHref(route, params)).toEqual({ pathname, params: expected });
  });

  it("falls back to home when a needed param is missing", () => {
    expect(parentHref("projects/[id]/tasks/new", {})).toBe("/");
  });
});
