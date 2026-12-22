import { getToken } from "../../auth/token-store";
import type { PermissionState } from "./notificationLogic";
import type { PlannedNotification } from "./scheduler";
import { askBrowserPermission, currentWebPushState, isOptedOut, serverKey, subscribeAndRegister, unsubscribeAndForget } from "./webPush";
import type { WebPushState } from "./webPushState";

/**
 * The web build has no local schedule: the server sends Web Push at the reminder time (spec R7-R10). The same five
 * exports as the phone's module, so callers stay platform-free.
 */

const toPermission = (state: WebPushState): PermissionState =>
  state === "granted" ? "granted" : state === "default" ? "undetermined" : "denied";

export async function permissionState(): Promise<PermissionState> {
  return toPermission(currentWebPushState());
}

export async function requestPermission(): Promise<PermissionState> {
  const state = await askBrowserPermission();
  if (state === "granted") {
    // Subscribe now, not at the next app start. registerPushToken never throws and respects the opt-out.
    const token = await getToken().catch(() => null);
    if (token) await registerPushToken(token);
  }
  return toPermission(state);
}

/** Nothing is scheduled in a browser; the server pushes. */
export async function applySchedule(_requests: PlannedNotification[]): Promise<void> {}

/** Refreshes this browser's subscription once permission is granted and the server has Web Push on. Never throws. */
export async function registerPushToken(authToken: string): Promise<void> {
  try {
    if (currentWebPushState() !== "granted" || isOptedOut()) return;
    const key = await serverKey();
    if (key === null || key === "off") return;
    await subscribeAndRegister(authToken, key);
  } catch {
    // No network or the browser refused: try again at the next start.
  }
}

/** Sign-out: this browser's subscription leaves the person. Never throws. */
export async function clearNotificationsOnSignOut(authToken: string | null): Promise<void> {
  try {
    await unsubscribeAndForget(authToken);
  } catch {
    // Best effort.
  }
}
