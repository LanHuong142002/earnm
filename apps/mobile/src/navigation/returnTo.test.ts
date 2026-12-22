import { describe, expect, it } from "vitest";

import { createReturnTracker, safeReturnPath } from "./returnTo";

describe("safeReturnPath", () => {
  it.each(["/projects", "/projects/p1/tasks/t1", "/projects/p1/drafts/new?ideaId=i1"])("keeps %s", (path) => {
    expect(safeReturnPath(path)).toBe(path);
  });

  it.each([
    null,
    undefined,
    42,
    "",
    "projects",
    "//evil.example",
    "//evil.example/path",
    "/\\evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "https://evil.example",
    "javascript:alert(1)",
    "/",
    "/?x=1",
    "/sign-in",
    "/sign-up?x=1",
  ])("rejects %j", (path) => {
    expect(safeReturnPath(path)).toBeNull();
  });
});

describe("createReturnTracker", () => {
  const path = "/projects/p1/tasks/t1";

  it("returns the launch path once, after sign-in", () => {
    const track = createReturnTracker(path);
    expect(track("signedOut", "loading")).toBeNull();
    expect(track("signedIn", "ready")).toBe(path);
    expect(track("signedOut", "loading")).toBeNull();
    expect(track("signedIn", "ready")).toBeNull();
  });

  it("forgets the launch path when the saved session is good", () => {
    const track = createReturnTracker(path);
    expect(track("signedIn", "loading")).toBeNull();
    expect(track("signedIn", "ready")).toBeNull();
    track("signedOut", "loading");
    expect(track("signedIn", "ready")).toBeNull();
  });

  it("keeps the launch path when the saved session turns out to be expired", () => {
    const track = createReturnTracker(path);
    track("signedIn", "loading");
    track("signedOut", "loading");
    expect(track("signedIn", "ready")).toBe(path);
  });

  it("returns nothing for an unsafe launch path", () => {
    const track = createReturnTracker("//evil.example");
    track("signedOut", "loading");
    expect(track("signedIn", "ready")).toBeNull();
  });
});

describe("postSignInTarget", () => {
  it("goes to the saved page, else a clean home", async () => {
    const { postSignInTarget } = await import("./returnTo");
    expect(postSignInTarget("/projects/p/tasks/t")).toBe("/projects/p/tasks/t");
    expect(postSignInTarget(null)).toBe("/");
  });
});
