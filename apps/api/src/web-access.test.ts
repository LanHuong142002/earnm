import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import type { PrismaClient } from "../generated/prisma/client.js";

const ALLOWED = "https://app.example.com";
const app = createApp({
  prisma: {} as unknown as PrismaClient,
  now: () => new Date(),
  webOrigins: [ALLOWED],
});

describe("web access: CORS and security headers", () => {
  it("answers an allowed origin with Access-Control-Allow-Origin and no credentials", async () => {
    const res = await request(app).get("/health").set("Origin", ALLOWED);
    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe(ALLOWED);
    expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
  });

  it("does not answer a foreign origin", async () => {
    const res = await request(app).get("/health").set("Origin", "https://evil.example.com");
    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("matches exactly, not by prefix", async () => {
    const res = await request(app).get("/health").set("Origin", `${ALLOWED}.evil.com`);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("works without an Origin header", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("answers a preflight from the allowed origin with 204 and Authorization allowed", async () => {
    const res = await request(app)
      .options("/projects")
      .set("Origin", ALLOWED)
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "authorization,content-type");
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe(ALLOWED);
    expect(res.headers["access-control-allow-headers"]?.toLowerCase()).toContain("authorization");
  });

  it("gives a preflight from a foreign origin no allow headers", async () => {
    const res = await request(app)
      .options("/projects")
      .set("Origin", "https://evil.example.com")
      .set("Access-Control-Request-Method", "POST");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("allows nothing cross-origin when no origins are configured", async () => {
    const bare = createApp({ prisma: {} as unknown as PrismaClient, now: () => new Date() });
    const res = await request(bare).get("/health").set("Origin", ALLOWED);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("sets security headers and hides X-Powered-By", async () => {
    const res = await request(app).get("/nope");
    expect(res.status).toBe(404);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["referrer-policy"]).toBeDefined();
    expect(res.headers["strict-transport-security"]).toBeDefined();
    expect(res.headers["content-security-policy"]).toBeUndefined();
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("denies framing", async () => {
    const res = await request(app).get("/health");
    expect(res.headers["x-frame-options"]).toBe("DENY");
  });
});

describe("WEB_ORIGINS config", () => {
  const base = { DATABASE_URL: "postgres://x", INTERNAL_SECRET: "s".repeat(32) };
  it("defaults to none", () => {
    expect(loadConfig(base).webOrigins).toEqual([]);
  });
  it("splits and trims, dropping empties", () => {
    const c = loadConfig({ ...base, WEB_ORIGINS: " https://a.com , ,https://b.com," });
    expect(c.webOrigins).toEqual(["https://a.com", "https://b.com"]);
  });
  it("accepts valid origins including a port and http", () => {
    const c = loadConfig({ ...base, WEB_ORIGINS: "http://localhost:8081,https://a.com" });
    expect(c.webOrigins).toEqual(["http://localhost:8081", "https://a.com"]);
  });
  it.each([
    ["trailing slash", "https://a.com/"],
    ["path", "https://a.com/app"],
    ["missing scheme", "a.com"],
    ["garbage", "not a url"],
    ["non-http scheme", "ftp://a.com"],
  ])("rejects %s, naming the entry", (_name, bad) => {
    let message = "";
    try {
      loadConfig({ ...base, WEB_ORIGINS: `https://ok.com,${bad}` });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain("WEB_ORIGINS");
    expect(message).toContain(bad);
  });
});

