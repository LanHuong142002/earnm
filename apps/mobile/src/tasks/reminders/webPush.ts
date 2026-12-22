import { ApiError, deleteWebPushSubscription, getWebPushKey, putWebPushSubscription } from "../../lib/api";
import {
  isIos,
  isStandalone,
  urlBase64ToUint8Array,
  webPushState,
  webPushSupported,
  type WebPushState,
} from "./webPushState";

/** The browser side of Web Push. Only called on the web build; every function is safe where the APIs are missing. */

const SW_URL = "/sw.js";

function hasApis() {
  const g = globalThis as { navigator?: Navigator; Notification?: unknown; PushManager?: unknown };
  return webPushSupported({
    serviceWorker: !!g.navigator && "serviceWorker" in g.navigator,
    pushManager: typeof g.PushManager !== "undefined",
    notification: typeof g.Notification !== "undefined",
  });
}

/** Where this browser stands: unsupported, needs the Home Screen (iPhone), or the notification permission. */
export function currentWebPushState(): WebPushState {
  const nav = (globalThis as { navigator?: Navigator & { standalone?: boolean } }).navigator;
  const supported = hasApis();
  const permission = supported ? (Notification.permission === "granted" ? "granted" : Notification.permission === "denied" ? "denied" : "default") : "default";
  return webPushState({
    supported,
    ios: nav ? isIos(nav.userAgent, nav.platform, nav.maxTouchPoints ?? 0) : false,
    standalone: isStandalone({
      navigatorStandalone: nav?.standalone,
      displayModeStandalone: typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches,
    }),
    permission,
  });
}

/** Shows the browser's own question; call it from a tap. */
export async function askBrowserPermission(): Promise<WebPushState> {
  if (hasApis()) await Notification.requestPermission();
  return currentWebPushState();
}

/** Whether the server has Web Push on (a public key to subscribe with). Null on a network failure. */
export async function serverKey(): Promise<string | "off" | null> {
  try {
    return (await getWebPushKey()).publicKey;
  } catch (error) {
    return error instanceof ApiError && error.status === 404 ? "off" : null;
  }
}

async function existing(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration(SW_URL);
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** True when this browser holds a push subscription. */
export async function isSubscribed(): Promise<boolean> {
  try {
    return hasApis() && (await existing()) !== null;
  } catch {
    return false;
  }
}

/** Registers the worker, subscribes (reusing a subscription) and tells the server. Throws on failure. */
export async function subscribeAndRegister(authToken: string, publicKey: string): Promise<void> {
  const registration = await navigator.serviceWorker.register(SW_URL);
  await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
    }));
  await putWebPushSubscription(authToken, subscription.toJSON());
}

/** Drops this browser's subscription and tells the server. The server call never blocks the local unsubscribe. */
export async function unsubscribeAndForget(authToken: string | null): Promise<void> {
  if (!hasApis()) return;
  let subscription: PushSubscription | null = null;
  try {
    subscription = await existing();
  } catch {
    return;
  }
  if (!subscription) return;
  const endpoint = subscription.endpoint;
  await subscription.unsubscribe().catch(() => undefined);
  if (authToken) await deleteWebPushSubscription(authToken, endpoint).catch(() => undefined);
}

const OPT_OUT_KEY = "earnm.webpush.off";

/** Remembers that the person turned notifications off here, so the app-start refresh doesn't turn them back on. */
export function setOptedOut(off: boolean): void {
  try {
    if (off) localStorage.setItem(OPT_OUT_KEY, "1");
    else localStorage.removeItem(OPT_OUT_KEY);
  } catch {
    // Storage blocked: the refresh may re-subscribe; turning off again is harmless.
  }
}

export function isOptedOut(): boolean {
  try {
    return localStorage.getItem(OPT_OUT_KEY) === "1";
  } catch {
    return false;
  }
}
