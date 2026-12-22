import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { getAuth, requireAuth } from "../auth/require-auth.js";
import { normalizeIp } from "../auth/rate-limit.js";
import { generateToken, hashToken } from "../auth/sessions.js";
import { AppError } from "../http/errors.js";
import { buildFeed } from "./feed.js";

const FILE_PATTERN = /^([A-Za-z0-9_-]{43,})\.ics$/;
export const FAILED_LOOKUPS_PER_IP_PER_MINUTE = 60;
export const FEEDS_SERVED_PER_FEED_PER_MINUTE = 30;
const WINDOW_MS = 60_000;

/**
 * Fixed-window counter per key. In memory; stale buckets are swept once the map grows.
 * `blocked` only reads; `hit` counts one event and returns false once over the limit.
 */
function createWindowCounter(now: () => Date, limit: number) {
  const buckets = new Map<string, { start: number; count: number }>();
  const live = (key: string, t: number) => {
    const b = buckets.get(key);
    return b && t - b.start < WINDOW_MS ? b : undefined;
  };
  return {
    blocked(key: string): boolean {
      const b = live(key, now().getTime());
      return b !== undefined && b.count >= limit;
    },
    hit(key: string): boolean {
      const t = now().getTime();
      if (buckets.size > 1000) {
        for (const [k, b] of buckets) if (t - b.start >= WINDOW_MS) buckets.delete(k);
      }
      const b = live(key, t);
      if (!b) {
        buckets.set(key, { start: t, count: 1 });
        return limit >= 1;
      }
      b.count += 1;
      return b.count <= limit;
    },
  };
}

/**
 * Per-person calendar feed. Mounted at the app root: `/me/calendar-feed` (signed in) manages
 * the link, and the public `/calendar/<token>.ics` serves it. Only the token's sha256 is stored,
 * and the token is never logged or returned except once, inside the new path.
 */
export function createCalendarRouter(deps: {
  prisma: PrismaClient;
  now: () => Date;
  webOrigin?: string | undefined;
}): Router {
  const { prisma } = deps;
  const router = Router();
  const failedByIp = createWindowCounter(deps.now, FAILED_LOOKUPS_PER_IP_PER_MINUTE);
  const servedByFeed = createWindowCounter(deps.now, FEEDS_SERVED_PER_FEED_PER_MINUTE);
  const auth = requireAuth(deps);

  router.get("/me/calendar-feed", auth, async (_req, res, next) => {
    try {
      const feed = await prisma.calendarFeed.findUnique({ where: { userId: getAuth(res.locals).userId } });
      res.json({ on: feed !== null, createdAt: feed ? feed.createdAt.toISOString() : null });
    } catch (err) {
      next(err);
    }
  });

  router.post("/me/calendar-feed", auth, async (_req, res, next) => {
    try {
      const userId = getAuth(res.locals).userId;
      const { token, tokenHash } = generateToken();
      const createdAt = deps.now();
      await prisma.calendarFeed.upsert({
        where: { userId },
        create: { userId, tokenHash, createdAt },
        update: { tokenHash, createdAt },
      });
      res.json({ path: `/calendar/${token}.ics`, createdAt: createdAt.toISOString() });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/me/calendar-feed", auth, async (_req, res, next) => {
    try {
      await prisma.calendarFeed.deleteMany({ where: { userId: getAuth(res.locals).userId } });
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  router.get("/calendar/:file", async (req, res, next) => {
    try {
      const ip = normalizeIp(req.ip ?? "unknown");
      if (failedByIp.blocked(ip)) {
        throw new AppError(429, "rate_limited", "Too many requests.");
      }
      const match = FILE_PATTERN.exec(req.params["file"] ?? "");
      const feed = match
        ? await prisma.calendarFeed.findUnique({ where: { tokenHash: hashToken(match[1] as string) } })
        : null;
      if (!feed) {
        failedByIp.hit(ip);
        res.status(404).end();
        return;
      }
      if (!servedByFeed.hit(feed.userId)) {
        throw new AppError(429, "rate_limited", "Too many requests.");
      }
      const body = await buildFeed(prisma, feed.userId, deps.now(), deps.webOrigin);
      res
        .status(200)
        .set("Content-Type", "text/calendar; charset=utf-8")
        .set("Cache-Control", "private, no-store, max-age=0")
        .send(body);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
