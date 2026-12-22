import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "./config.js";

import { generateVAPIDKeys } from "web-push";

const SECRET = "s".repeat(32);
const base = { DATABASE_URL: "postgres://x", INTERNAL_SECRET: SECRET };

function failure(env: Record<string, string | undefined>): ConfigError {
  try {
    loadConfig(env);
  } catch (err) {
    expect(err).toBeInstanceOf(ConfigError);
    return err as ConfigError;
  }
  throw new Error("expected loadConfig to throw");
}

describe("loadConfig", () => {
  it("returns the values with defaults for TRUST_PROXY and PORT", () => {
    expect(loadConfig(base)).toEqual({
      databaseUrl: "postgres://x",
      trustProxy: 0,
      internalSecret: SECRET,
      port: 3000,
      inviteInstallUrl: null,
      inviteCodeKey: null,
      cloudinary: null,
      expoAccessToken: null,
      webOrigins: [],
      webPush: null,
    });
  });

  it("reads an optional EXPO_ACCESS_TOKEN", () => {
    expect(loadConfig({ ...base, EXPO_ACCESS_TOKEN: "tok" }).expoAccessToken).toBe("tok");
    expect(loadConfig({ ...base, EXPO_ACCESS_TOKEN: "" }).expoAccessToken).toBeNull();
  });

  it.each([undefined, ""])("treats INVITE_INSTALL_URL %j as unset", (value) => {
    expect(loadConfig({ ...base, INVITE_INSTALL_URL: value }).inviteInstallUrl).toBeNull();
  });

  it("reads an https INVITE_INSTALL_URL", () => {
    expect(
      loadConfig({ ...base, INVITE_INSTALL_URL: "https://testflight.apple.com/join/abc" })
        .inviteInstallUrl,
    ).toBe("https://testflight.apple.com/join/abc");
  });

  it.each(["http://example.com/x", "not a url", "javascript:alert(1)", "ftp://example.com"])(
    "rejects a non-https INVITE_INSTALL_URL %j without echoing it",
    (value) => {
      const err = failure({ ...base, INVITE_INSTALL_URL: value });
      expect(err.message).toContain("INVITE_INSTALL_URL");
      expect(err.message).not.toContain(value);
    },
  );

  it("turns photos on only when all three Cloudinary variables are set", () => {
    const all = {
      CLOUDINARY_CLOUD_NAME: "demo",
      CLOUDINARY_API_KEY: "key123",
      CLOUDINARY_API_SECRET: "secret456",
    };
    expect(loadConfig({ ...base, ...all }).cloudinary).toEqual({
      cloudName: "demo",
      apiKey: "key123",
      apiSecret: "secret456",
    });
    expect(loadConfig({ ...base, CLOUDINARY_CLOUD_NAME: "demo" }).cloudinary).toBeNull();
    expect(loadConfig({ ...base, ...all, CLOUDINARY_API_SECRET: "" }).cloudinary).toBeNull();
  });

  it("reads TRUST_PROXY and PORT when set", () => {
    const cfg = loadConfig({ ...base, TRUST_PROXY: "2", PORT: "8080" });
    expect(cfg.trustProxy).toBe(2);
    expect(cfg.port).toBe(8080);
  });

  it("rejects a missing DATABASE_URL", () => {
    expect(failure({ INTERNAL_SECRET: SECRET }).message).toBe("DATABASE_URL is not set.");
  });

  it("rejects a bad TRUST_PROXY", () => {
    expect(failure({ ...base, TRUST_PROXY: "-1" }).message).toBe(
      "TRUST_PROXY must be a non-negative integer (the number of proxy hops).",
    );
  });

  it.each([undefined, ""])("rejects a missing INTERNAL_SECRET (%j)", (value) => {
    expect(failure({ ...base, INTERNAL_SECRET: value }).message).toContain("INTERNAL_SECRET");
  });

  it("rejects a 31-character INTERNAL_SECRET without echoing it", () => {
    const short = "k".repeat(31);
    const err = failure({ ...base, INTERNAL_SECRET: short });
    expect(err.message).toContain("INTERNAL_SECRET");
    expect(err.message).toContain("32");
    expect(err.message).not.toContain(short);
  });

  it.each([
    ["leading space", ` ${"k".repeat(40)}`],
    ["trailing space", `${"k".repeat(40)} `],
    ["trailing newline", `${"k".repeat(40)}
`],
    ["inner space", `${"k".repeat(20)} ${"k".repeat(20)}`],
  ])("rejects an INTERNAL_SECRET with whitespace (%s) without echoing it", (_label, value) => {
    const err = failure({ ...base, INTERNAL_SECRET: value });
    expect(err.message).toContain("INTERNAL_SECRET");
    expect(err.message).toContain("spaces or line breaks");
    expect(err.message).not.toContain("kkkk");
  });

  it("accepts a 32-character INTERNAL_SECRET", () => {
    expect(loadConfig(base).internalSecret).toBe(SECRET);
  });
  it.each([undefined, ""])("treats INVITE_CODE_KEY %j as unset", (value) => {
    expect(loadConfig({ ...base, INVITE_CODE_KEY: value }).inviteCodeKey).toBeNull();
  });

  it("reads a 32-character INVITE_CODE_KEY", () => {
    const key = "i".repeat(32);
    expect(loadConfig({ ...base, INVITE_CODE_KEY: key }).inviteCodeKey).toBe(key);
  });

  it.each([
    ["short", "k".repeat(31)],
    ["inner space", `${"k".repeat(20)} ${"k".repeat(20)}`],
    ["trailing newline", `${"k".repeat(40)}
`],
  ])("rejects an INVITE_CODE_KEY that is %s without echoing it", (_label, value) => {
    const err = failure({ ...base, INVITE_CODE_KEY: value });
    expect(err.message).toContain("INVITE_CODE_KEY");
    expect(err.message).not.toContain("kkkk");
  });

  describe("Web Push (VAPID)", () => {
    const keys = generateVAPIDKeys();
    const vapid = { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: "mailto:owner@example.com" };

    it("is off when none of the three variables is set", () => {
      expect(loadConfig(base).webPush).toBeNull();
      expect(loadConfig({ ...base, VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "", VAPID_SUBJECT: "" }).webPush).toBeNull();
    });

    it("is on when all three are valid", () => {
      expect(loadConfig({ ...base, ...vapid }).webPush).toEqual({
        publicKey: keys.publicKey,
        privateKey: keys.privateKey,
        subject: "mailto:owner@example.com",
      });
      expect(loadConfig({ ...base, ...vapid, VAPID_SUBJECT: "https://app.example.com" }).webPush?.subject).toBe(
        "https://app.example.com",
      );
    });

    it.each(["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"] as const)(
      "refuses to start when only %s is missing, naming it",
      (name) => {
        const err = failure({ ...base, ...vapid, [name]: "" });
        expect(err.message).toContain(name);
        expect(err.message).not.toContain(keys.privateKey);
      },
    );

    it.each([
      ["VAPID_PUBLIC_KEY", "not-a-key"],
      ["VAPID_PUBLIC_KEY", generateVAPIDKeys().privateKey],
      ["VAPID_PRIVATE_KEY", "short"],
      ["VAPID_PRIVATE_KEY", keys.publicKey],
      ["VAPID_SUBJECT", "owner@example.com"],
      ["VAPID_SUBJECT", "http://app.example.com"],
    ])("rejects an invalid %s without echoing its value", (name, value) => {
      const err = failure({ ...base, ...vapid, [name]: value });
      expect(err.message).toContain(name);
      expect(err.message).not.toContain(value);
    });

    it("rejects a private key that does not belong to the public key, naming VAPID_PRIVATE_KEY without values", () => {
      const other = generateVAPIDKeys();
      const err = failure({ ...base, ...vapid, VAPID_PRIVATE_KEY: other.privateKey });
      expect(err.message).toContain("VAPID_PRIVATE_KEY");
      expect(err.message).not.toContain(other.privateKey);
      expect(err.message).not.toContain(keys.publicKey);
    });
  });
});
