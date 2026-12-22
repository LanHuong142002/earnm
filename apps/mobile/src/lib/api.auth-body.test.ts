import { afterEach, describe, expect, it, vi } from "vitest";

import { signIn, signUp } from "./api";

afterEach(() => vi.unstubAllGlobals());

function stubFetch() {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ token: "t", user: {} }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
const sentBody = (m: ReturnType<typeof stubFetch>) => JSON.parse((m.mock.calls[0] as any)[1].body);

describe("auth request body", () => {
  it("sign-in says client: app on native", async () => {
    const m = stubFetch();
    await signIn("a@b.c", "pw");
    expect(sentBody(m)).toEqual({ email: "a@b.c", password: "pw", client: "app" });
  });
  it("sign-up says client: app on native", async () => {
    const m = stubFetch();
    await signUp("a@b.c", "pw", "A");
    expect(sentBody(m)).toEqual({ email: "a@b.c", password: "pw", displayName: "A", client: "app" });
  });
});
