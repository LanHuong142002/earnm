import type { Express } from "express";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { createClock, expectError, prisma, useTestApp, type TestClock } from "../test/helpers.js";
import { verifyPassword } from "./password.js";
import { hashToken } from "./sessions.js";

const PASSWORD = "correct horse battery";
const WRONG = "wrong password!";
const MINUTE = 60 * 1000;

describe("auth routes", () => {
  // Registers the table-truncating hook. Each test builds its own app so that
  // limiter state never leaks between tests.
  useTestApp();

  function fresh(trustProxy = 0): { app: Express; clock: TestClock } {
    const clock = createClock();
    return { app: createApp({ prisma, now: clock.now, trustProxy }), clock };
  }

  function signUp(
    app: Express,
    email = "ana@example.com",
    password = PASSWORD,
    displayName = "Ana",
  ) {
    return request(app).post("/auth/sign-up").send({ email, password, displayName });
  }

  function signIn(app: Express, email: string, password: string) {
    return request(app).post("/auth/sign-in").send({ email, password });
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("sign-up", () => {
    it("creates the user and returns a working token", async () => {
      const { app } = fresh();
      const res = await signUp(app);
      expect(res.status).toBe(201);
      expect(typeof res.body.token).toBe("string");
      expect(res.body.user).toEqual({
        id: expect.any(String),
        email: "ana@example.com",
        displayName: "Ana",
        language: null,
      });
      const out = await request(app)
        .post("/auth/sign-out")
        .set("Authorization", `Bearer ${res.body.token}`);
      expect(out.status).toBe(204);
    });

    it.each([
      ["email", { email: "not-an-email" }],
      ["password", { password: "1234567" }],
      ["password", { password: "a".repeat(129) }],
      ["password", { password: "😀😀😀😀" }],
      ["displayName", { displayName: "" }],
      ["displayName", { displayName: "   " }],
      ["displayName", { displayName: "a".repeat(51) }],
    ])("rejects an invalid %s", async (field, override) => {
      const { app } = fresh();
      const res = await request(app)
        .post("/auth/sign-up")
        .send({ email: "ana@example.com", password: PASSWORD, displayName: "Ana", ...override });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("validation_failed");
      expect(res.body.error.message).toContain(field);
      expect(await prisma.user.count()).toBe(0);
    });

    it("accepts a 26-emoji display name and counts characters, not UTF-16 units", async () => {
      const { app } = fresh();
      const res = await signUp(app, "emoji@example.com", PASSWORD, "😀".repeat(26));
      expect(res.status).toBe(201);
      expect(res.body.user.displayName).toBe("😀".repeat(26));
      const tooLong = await signUp(app, "emoji2@example.com", PASSWORD, "😀".repeat(51));
      expect(tooLong.status).toBe(400);
    });

    it("accepts an 8-emoji password and normalises the display name to NFC", async () => {
      const { app } = fresh();
      const res = await signUp(app, "nfc@example.com", "😀".repeat(8), "Café");
      expect(res.status).toBe(201);
      expect(res.body.user.displayName).toBe("Café");
    });

    it("names every failing field in the validation message, exactly", async () => {
      const { app } = fresh();
      const res = await request(app)
        .post("/auth/sign-up")
        .send({ email: "nope", password: "short", displayName: "Ana" });
      expectError(res, 400, "validation_failed");
      expect(res.body.error.message).toBe("Invalid fields: email, password.");
    });

    it("normalises the email", async () => {
      const { app } = fresh();
      const res = await signUp(app, "  Ana@Example.COM ");
      expect(res.status).toBe(201);
      const stored = await prisma.user.findMany();
      expect(stored).toHaveLength(1);
      expect(stored[0]?.email).toBe("ana@example.com");
    });

    it("stores a hash that verifies only with the password", async () => {
      const { app } = fresh();
      await signUp(app);
      const user = await prisma.user.findFirstOrThrow();
      expect(user.passwordHash).not.toBe(PASSWORD);
      expect(user.passwordHash).not.toContain(PASSWORD);
      expect(await verifyPassword(PASSWORD, user.passwordHash)).toBe(true);
      expect(await verifyPassword(WRONG, user.passwordHash)).toBe(false);
    });

    it("never logs the password", async () => {
      const { app } = fresh();
      const spies = (["log", "error", "warn", "info"] as const).map((m) =>
        vi.spyOn(console, m).mockImplementation(() => {}),
      );
      await signUp(app);
      await signIn(app, "ana@example.com", WRONG);
      await signIn(app, "ana@example.com", PASSWORD);
      await signUp(app, "bad-email", "short-pw-but-8");
      for (const spy of spies) {
        for (const call of spy.mock.calls) {
          const text = JSON.stringify(call);
          expect(text).not.toContain(PASSWORD);
          expect(text).not.toContain(WRONG);
          expect(text).not.toContain("short-pw-but-8");
        }
      }
    });

    it("refuses a duplicate email in another case", async () => {
      const { app } = fresh();
      expect((await signUp(app)).status).toBe(201);
      const res = await signUp(app, "ANA@example.com");
      expectError(res, 409, "email_in_use");
    });

    it("creates exactly one user for two parallel sign-ups", async () => {
      const { app } = fresh();
      const results = await Promise.all([signUp(app), signUp(app)]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await prisma.user.count()).toBe(1);
    });
  });

  describe("sign-in", () => {
    it("accepts a decomposed (NFD) form of a password created in NFC", async () => {
      const { app } = fresh();
      const nfc = "mật khẩu việt".normalize("NFC");
      const nfd = nfc.normalize("NFD");
      expect(nfd).not.toBe(nfc);
      expect((await signUp(app, "ana@example.com", nfc)).status).toBe(201);
      const res = await signIn(app, "ana@example.com", nfd);
      expect(res.status).toBe(200);
    });

    it("returns a token and user, and stores only the token hash", async () => {
      const { app } = fresh();
      await signUp(app);
      const res = await signIn(app, " ANA@example.com", PASSWORD);
      expect(res.status).toBe(200);
      expect(res.body.user.email).toBe("ana@example.com");
      const hashes = (await prisma.session.findMany()).map((s) => s.tokenHash);
      expect(hashes).toHaveLength(2);
      expect(hashes).toContain(hashToken(res.body.token));
      expect(hashes).not.toContain(res.body.token);
    });

    it("answers unknown email and wrong password identically", async () => {
      const { app } = fresh();
      await signUp(app);
      const wrong = await signIn(app, "ana@example.com", WRONG);
      const unknown = await signIn(app, "nobody@example.com", WRONG);
      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(wrong.status);
      expect(unknown.body).toEqual(wrong.body);
      expect(wrong.body.error).toEqual({
        code: "invalid_credentials",
        message: "Wrong email or password.",
      });
    });

    it("rejects malformed input with a validation error", async () => {
      const { app } = fresh();
      const res = await signIn(app, "nope", "x");
      expectError(res, 400, "validation_failed");
    });

    it("blocks the 6th failure for an email from one IP, even with the right password, until the window passes", async () => {
      const { app, clock } = fresh();
      await signUp(app);
      for (let i = 0; i < 5; i++) {
        expect((await signIn(app, "ana@example.com", WRONG)).status).toBe(401);
      }
      const blocked = await signIn(app, "ana@example.com", PASSWORD);
      expectError(blocked, 429, "too_many_attempts");
      clock.advanceMs(15 * MINUTE);
      expect((await signIn(app, "ana@example.com", PASSWORD)).status).toBe(200);
    });

    it("lets the same email sign in from another IP while the first IP is blocked", async () => {
      const { app } = fresh(1);
      await signUp(app);
      const from = (ip: string, password: string) =>
        request(app)
          .post("/auth/sign-in")
          .set("X-Forwarded-For", ip)
          .send({ email: "ana@example.com", password });
      for (let i = 0; i < 5; i++) expect((await from("203.0.113.1", WRONG)).status).toBe(401);
      expectError(await from("203.0.113.1", PASSWORD), 429, "too_many_attempts");
      expect((await from("203.0.113.2", WRONG)).status).toBe(401);
      expect((await from("203.0.113.2", PASSWORD)).status).toBe(200);
    }, 30_000);

    it("blocks the 51st failure for one email across many IPs", async () => {
      const { app } = fresh(1);
      const attempt = (i: number) =>
        request(app)
          .post("/auth/sign-in")
          .set("X-Forwarded-For", `198.51.${100 + Math.floor(i / 200)}.${i % 200}`)
          .send({ email: "ana@example.com", password: WRONG });
      // Unknown email: each check costs one dummy scrypt. Sequential keeps it deterministic.
      for (let i = 0; i < 50; i++) expect((await attempt(i)).status).toBe(401);
      expectError(await attempt(50), 429, "too_many_attempts");
    }, 120_000);

    it("blocks the 21st failure from one IP across different emails", async () => {
      const { app } = fresh(1);
      const attempt = (email: string, ip: string) =>
        request(app)
          .post("/auth/sign-in")
          .set("X-Forwarded-For", ip)
          .send({ email, password: WRONG });
      for (let i = 0; i < 20; i++) {
        expect((await attempt(`user${i}@example.com`, "203.0.113.7")).status).toBe(401);
      }
      const blocked = await attempt("user99@example.com", "203.0.113.7");
      expectError(blocked, 429, "too_many_attempts");
      expect((await attempt("user99@example.com", "203.0.113.8")).status).toBe(401);
      // 22 deliberately slow password checks against a remote database exceed the 5 s default.
    }, 30_000);
    it("ignores a spoofed X-Forwarded-For when no proxy is trusted", async () => {
      const { app } = fresh();
      for (let i = 0; i < 5; i++) {
        const res = await request(app)
          .post("/auth/sign-in")
          .set("X-Forwarded-For", `198.51.100.${i}`)
          .send({ email: "ana@example.com", password: WRONG });
        expect(res.status).toBe(401);
      }
      // A new forged address does not give the caller a fresh email bucket.
      const res = await request(app)
        .post("/auth/sign-in")
        .set("X-Forwarded-For", "198.51.100.99")
        .send({ email: "ana@example.com", password: WRONG });
      expectError(res, 429, "too_many_attempts");
    });

    it("does not let a spoofed X-Forwarded-For escape the IP limit", async () => {
      const { app } = fresh();
      for (let i = 0; i < 20; i++) {
        const res = await request(app)
          .post("/auth/sign-in")
          .set("X-Forwarded-For", `198.51.100.${i}`)
          .send({ email: `user${i}@example.com`, password: WRONG });
        expect(res.status).toBe(401);
      }
      const res = await request(app)
        .post("/auth/sign-in")
        .set("X-Forwarded-For", "198.51.100.200")
        .send({ email: "other@example.com", password: WRONG });
      expectError(res, 429, "too_many_attempts");
    }, 30_000);

    it("lets at most 5 of 10 parallel wrong-password attempts reach the password check", async () => {
      const { app } = fresh();
      await signUp(app);
      const results = await Promise.all(
        Array.from({ length: 10 }, () => signIn(app, "ana@example.com", WRONG)),
      );
      const blocked = results.filter((r) => r.status === 429);
      expect(blocked.length).toBeGreaterThanOrEqual(5);
      for (const r of results) {
        if (r.status === 429) expectError(r, 429, "too_many_attempts");
        else expectError(r, 401, "invalid_credentials");
      }
    });
  });

  describe("sign-up limit", () => {
    it("does not count invalid bodies toward the limit", async () => {
      const { app } = fresh();
      for (let i = 0; i < 10; i++) {
        expect((await signUp(app, "nope")).status).toBe(400);
      }
      expect((await signUp(app, "first@example.com")).status).toBe(201);
    });

    it("blocks the 11th valid attempt from one IP and frees it after 15 minutes", { timeout: 60_000 }, async () => {
      const { app, clock } = fresh();
      expect((await signUp(app, "u0@example.com")).status).toBe(201);
      // A 409 still counts.
      expect((await signUp(app, "u0@example.com")).status).toBe(409);
      for (let i = 1; i < 9; i++) {
        expect((await signUp(app, `u${i}@example.com`)).status).toBe(201);
      }
      // 10 attempts so far (9 created + 1 conflict).
      expectError(await signUp(app, "late@example.com"), 429, "too_many_attempts");
      clock.advanceMs(15 * MINUTE);
      expect((await signUp(app, "late@example.com")).status).toBe(201);
    });
  });

  describe("sign-out", () => {
    it("revokes only the current session", async () => {
      const { app } = fresh();
      const first = await signUp(app);
      const second = await signIn(app, "ana@example.com", PASSWORD);
      const out = await request(app)
        .post("/auth/sign-out")
        .set("Authorization", `Bearer ${first.body.token}`);
      expect(out.status).toBe(204);
      const again = await request(app)
        .post("/auth/sign-out")
        .set("Authorization", `Bearer ${first.body.token}`);
      expectError(again, 401, "not_signed_in");
      const other = await request(app)
        .post("/auth/sign-out")
        .set("Authorization", `Bearer ${second.body.token}`);
      expect(other.status).toBe(204);
    });

    it("requires a token", async () => {
      const { app } = fresh();
      const res = await request(app).post("/auth/sign-out");
      expectError(res, 401, "not_signed_in");
    });
  });
  describe("client expiry", () => {
    const DAY = 24 * 60 * MINUTE;

    it("sign-in with client web sets expiresAt 30 days out and the session dies then", async () => {
      const { app, clock } = fresh();
      await signUp(app);
      const start = clock.now().getTime();
      const res = await request(app)
        .post("/auth/sign-in")
        .send({ email: "ana@example.com", password: PASSWORD, client: "web" });
      expect(res.status).toBe(200);
      const row = await prisma.session.findUnique({ where: { tokenHash: hashToken(res.body.token) } });
      expect(row?.expiresAt?.getTime()).toBe(start + 30 * DAY);
      for (let i = 0; i < 29; i++) {
        clock.advanceMs(DAY);
        const ok = await request(app).get("/me").set("Authorization", `Bearer ${res.body.token}`);
        expect(ok.status).toBe(200);
      }
      clock.advanceMs(DAY);
      const gone = await request(app).get("/me").set("Authorization", `Bearer ${res.body.token}`);
      expect(gone.status).toBe(401);
    });

    it("sign-up with client web sets expiresAt", async () => {
      const { app, clock } = fresh();
      const res = await request(app).post("/auth/sign-up").send({
        email: "w@example.com", password: PASSWORD, displayName: "W", client: "web",
      });
      expect(res.status).toBe(201);
      const row = await prisma.session.findUnique({ where: { tokenHash: hashToken(res.body.token) } });
      expect(row?.expiresAt?.getTime()).toBe(clock.now().getTime() + 30 * DAY);
    });

    it("sign-in without client or with app leaves expiresAt null", async () => {
      const { app } = fresh();
      await signUp(app);
      const a = await signIn(app, "ana@example.com", PASSWORD);
      const b = await request(app)
        .post("/auth/sign-in")
        .send({ email: "ana@example.com", password: PASSWORD, client: "app" });
      for (const r of [a, b]) {
        const row = await prisma.session.findUnique({ where: { tokenHash: hashToken(r.body.token) } });
        expect(row?.expiresAt).toBeNull();
      }
    });

    describe("allowlisted web Origin", () => {
      const ORIGIN = "https://app.example.com";
      function withOrigins() {
        const clock = createClock();
        const app = createApp({ prisma, now: clock.now, trustProxy: 0, webOrigins: [ORIGIN] });
        return { app, clock };
      }

      it("caps sign-in at 30 days for an allowlisted Origin even with client app", async () => {
        const { app, clock } = withOrigins();
        await signUp(app);
        const start = clock.now().getTime();
        const res = await request(app)
          .post("/auth/sign-in")
          .set("Origin", ORIGIN)
          .send({ email: "ana@example.com", password: PASSWORD, client: "app" });
        expect(res.status).toBe(200);
        const row = await prisma.session.findUnique({ where: { tokenHash: hashToken(res.body.token) } });
        expect(row?.expiresAt?.getTime()).toBe(start + 30 * DAY);
      });

      it("caps sign-up at 30 days for an allowlisted Origin with no client", async () => {
        const { app, clock } = withOrigins();
        const res = await request(app)
          .post("/auth/sign-up")
          .set("Origin", ORIGIN)
          .send({ email: "o@example.com", password: PASSWORD, displayName: "O" });
        expect(res.status).toBe(201);
        const row = await prisma.session.findUnique({ where: { tokenHash: hashToken(res.body.token) } });
        expect(row?.expiresAt?.getTime()).toBe(clock.now().getTime() + 30 * DAY);
      });

      it("leaves expiresAt null with no Origin or a foreign Origin", async () => {
        const { app } = withOrigins();
        await signUp(app);
        const none = await signIn(app, "ana@example.com", PASSWORD);
        const foreign = await request(app)
          .post("/auth/sign-in")
          .set("Origin", "https://evil.example.com")
          .send({ email: "ana@example.com", password: PASSWORD });
        for (const r of [none, foreign]) {
          const row = await prisma.session.findUnique({ where: { tokenHash: hashToken(r.body.token) } });
          expect(row?.expiresAt).toBeNull();
        }
      });
    });

    it("rejects an invalid client value with 400", async () => {
      const { app } = fresh();
      await signUp(app);
      const res = await request(app)
        .post("/auth/sign-in")
        .send({ email: "ana@example.com", password: PASSWORD, client: "desktop" });
      expectError(res, 400, "validation_failed");
    });
  });
});
