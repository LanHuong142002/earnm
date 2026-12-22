import { sendNotification as webPushSend } from "web-push";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { endpointHost, isAllowedPushEndpoint } from "./pushEndpoint.js";

export interface WebPushItem {
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
  /** The notification as a JSON string; encrypted by the library. */
  payload: string;
  ttlSeconds: number;
  urgency?: "high" | "normal";
}

export interface WebPushResult {
  /** `delivered[i]` is true when the push service accepted `items[i]`. */
  delivered: boolean[];
  /** Endpoints the push service says no longer exist (404 or 410). */
  gone: string[];
}

export interface WebPushSender {
  send(items: WebPushItem[]): Promise<WebPushResult>;
}

export interface Vapid {
  publicKey: string;
  privateKey: string;
  subject: string;
}

type SendFn = (
  subscription: WebPushItem["subscription"],
  payload: string,
  options: { TTL: number; urgency: "high" | "normal"; vapidDetails: Vapid; timeout: number },
) => Promise<unknown>;

const CONCURRENCY = 10;
const TIMEOUT_MS = 10_000;

/**
 * Sends through the browsers' push services, a few at a time. A 404 or 410 means the browser
 * dropped the subscription (gone); any other failure leaves the item undelivered for a retry and is
 * logged by error name and status only, because endpoints are capability URLs and messages can echo them.
 */
export function createWebPushSender(vapid: Vapid, options: { sendNotification?: SendFn } = {}): WebPushSender {
  const sendFn = options.sendNotification ?? (webPushSend as unknown as SendFn);
  return {
    async send(items) {
      const delivered = items.map(() => false);
      const gone: string[] = [];
      let next = 0;
      async function worker(): Promise<void> {
        while (next < items.length) {
          const i = next++;
          const it = items[i]!;
          // Never call a host that is not a browser push service; report it gone so its row is deleted.
          if (!isAllowedPushEndpoint(it.subscription.endpoint)) {
            // The host only, never the endpoint (it is a secret): shows when a browser moves to a new push service.
            console.warn("web push: refused endpoint host", endpointHost(it.subscription.endpoint));
            gone.push(it.subscription.endpoint);
            continue;
          }
          try {
            await sendFn(it.subscription, it.payload, {
              TTL: it.ttlSeconds,
              urgency: it.urgency ?? "normal",
              vapidDetails: vapid,
              timeout: TIMEOUT_MS,
            });
            delivered[i] = true;
          } catch (err) {
            const status = (err as { statusCode?: unknown } | null)?.statusCode;
            if (status === 404 || status === 410) gone.push(it.subscription.endpoint);
            else console.error("web push: a notification could not be sent", err instanceof Error ? err.name : "unknown", typeof status === "number" ? status : "");
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
      return { delivered, gone };
    },
  };
}

/** A sender for tests: records every item, reports `gone` endpoints as gone, fails those in `failing`. */
export function createFakeWebSender(gone: Iterable<string> = []): WebPushSender & {
  sent: WebPushItem[];
  gone: Set<string>;
  failing: Set<string>;
} {
  const sent: WebPushItem[] = [];
  const goneSet = new Set(gone);
  const failing = new Set<string>();
  return {
    sent,
    gone: goneSet,
    failing,
    async send(items) {
      sent.push(...items);
      const endpoint = (it: WebPushItem) => it.subscription.endpoint;
      return {
        delivered: items.map((it) => !goneSet.has(endpoint(it)) && !failing.has(endpoint(it))),
        gone: items.map(endpoint).filter((e) => goneSet.has(e)),
      };
    },
  };
}

/** Sends, then deletes the subscriptions the push service says are gone. A throwing sender delivers nothing. */
export async function deliverWebPushes(
  prisma: PrismaClient,
  sender: WebPushSender,
  items: WebPushItem[],
): Promise<WebPushResult> {
  if (items.length === 0) return { delivered: [], gone: [] };
  let result: WebPushResult;
  try {
    result = await sender.send(items);
  } catch (err) {
    console.error("web push: sending failed", err instanceof Error ? err.name : "unknown");
    return { delivered: items.map(() => false), gone: [] };
  }
  if (result.gone.length > 0) {
    await prisma.webPushSubscription.deleteMany({ where: { endpoint: { in: result.gone } } });
  }
  return result;
}
