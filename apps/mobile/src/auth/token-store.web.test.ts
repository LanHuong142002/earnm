import { beforeEach, describe, expect, it } from "vitest";

import * as web from "./token-store.web";

function installStorage() {
  const data = new Map<string, string>();
  (globalThis as any).window = {
    localStorage: {
      getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    },
  };
  return data;
}

describe("token-store.web", () => {
  let data: Map<string, string>;
  beforeEach(() => {
    data = installStorage();
  });

  it("round-trips the token and removes it on delete", async () => {
    expect(await web.getToken()).toBeNull();
    await web.saveToken("abc");
    expect(await web.getToken()).toBe("abc");
    await web.deleteToken();
    expect(await web.getToken()).toBeNull();
    expect(data.has("session_token")).toBe(false);
  });

  it("round-trips and clears user id, language and pending flag", async () => {
    await web.saveStoredUserId("u1");
    await web.saveLanguageChoice("vi");
    await web.saveLanguagePendingSync();
    expect(await web.getStoredUserId()).toBe("u1");
    expect(await web.getLanguageChoice()).toBe("vi");
    expect(await web.getLanguagePendingSync()).toBe(true);
    await web.deleteStoredUserId();
    await web.deleteLanguageChoice();
    await web.deleteLanguagePendingSync();
    expect(await web.getStoredUserId()).toBeNull();
    expect(await web.getLanguageChoice()).toBeNull();
    expect(await web.getLanguagePendingSync()).toBe(false);
  });

  it("clearKeychainOnFreshInstall leaves the stored token alone", async () => {
    await web.saveToken("abc");
    await web.clearKeychainOnFreshInstall();
    expect(await web.getToken()).toBe("abc");
  });
});
