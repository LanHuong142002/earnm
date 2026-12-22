import { Router } from "express";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { getAuth, requireAuth } from "../auth/require-auth.js";
import { AppError } from "../http/errors.js";
import { isAllowedPushEndpoint } from "../push/pushEndpoint.js";

/** One person's browsers; registering past this drops the oldest. */
export const MAX_WEB_PUSH_PER_USER = 10;

const base64Url = z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/);

const subscriptionSchema = z
  .object({
    endpoint: z
      .url({ protocol: /^https$/ })
      .max(1000)
      .refine(isAllowedPushEndpoint, "Not a browser push service."),
    keys: z.object({ p256dh: base64Url, auth: base64Url }).strict(),
    expirationTime: z.number().nullable().optional(),
  })
  .strict();

const unsubscribeSchema = z.object({ endpoint: z.string().min(1).max(1000) }).strict();

/**
 * Web Push endpoints: the public VAPID key, and a signed-in person's browser subscriptions.
 * Endpoints are capability URLs (whoever has one can push to that browser), so they are
 * written here and read only by the sender: never returned by any route and never logged.
 */
export function createWebPushRouter(deps: {
  prisma: PrismaClient;
  now: () => Date;
  /** Null when web push is off. */
  webPushPublicKey: string | null;
}): Router {
  const { prisma } = deps;
  const router = Router();
  const auth = requireAuth(deps);

  router.get("/web-push/key", (_req, res, next) => {
    if (!deps.webPushPublicKey) return next(new AppError(404, "not_found", "Not found."));
    res.json({ publicKey: deps.webPushPublicKey });
  });

  router.put("/me/web-push", auth, async (req, res, next) => {
    try {
      if (!deps.webPushPublicKey) throw new AppError(404, "not_found", "Not found.");
      const body = subscriptionSchema.parse(req.body);
      const userId = getAuth(res.locals).userId;
      const { endpoint } = body;
      const { p256dh, auth: authKey } = body.keys;
      await prisma.$transaction(async (tx) => {
        // Taking an endpoint over from someone else, or registering again, makes it the newest.
        await tx.webPushSubscription.upsert({
          where: { endpoint },
          create: { endpoint, userId, p256dh, auth: authKey, createdAt: deps.now() },
          update: { userId, p256dh, auth: authKey, createdAt: deps.now() },
        });
        const surplus = await tx.webPushSubscription.findMany({
          where: { userId },
          orderBy: [{ createdAt: "desc" }, { endpoint: "asc" }],
          select: { endpoint: true },
          skip: MAX_WEB_PUSH_PER_USER,
        });
        if (surplus.length > 0) {
          await tx.webPushSubscription.deleteMany({ where: { endpoint: { in: surplus.map((s) => s.endpoint) } } });
        }
      });
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  // Works while web push is off too, so a person can always remove their own subscription.
  router.delete("/me/web-push", auth, async (req, res, next) => {
    try {
      const { endpoint } = unsubscribeSchema.parse(req.body);
      await prisma.webPushSubscription.deleteMany({ where: { endpoint, userId: getAuth(res.locals).userId } });
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
