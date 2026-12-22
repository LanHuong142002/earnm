/** Pure decisions behind browser notifications (Web Push). The browser calls live in `webPush.ts`. */

export type WebPushState = "unsupported" | "needs-home-screen" | "default" | "granted" | "denied";

/** Whether the browser has everything Web Push needs. */
export function webPushSupported(env: { serviceWorker: boolean; pushManager: boolean; notification: boolean }): boolean {
  return env.serviceWorker && env.pushManager && env.notification;
}

/** iPhone and iPad; iPadOS 13+ reports itself as a Mac with a touch screen. */
export function isIos(userAgent: string, platform: string, maxTouchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (platform === "MacIntel" && maxTouchPoints > 1);
}

/** Running as an installed Home Screen app. */
export function isStandalone(env: { navigatorStandalone: boolean | undefined; displayModeStandalone: boolean }): boolean {
  return env.navigatorStandalone === true || env.displayModeStandalone;
}

/**
 * One state for the Account section. On iOS, push only works for an app added to the Home Screen, so a Safari tab
 * is told to install first (Safari tabs also lack PushManager, hence the iOS check comes before "unsupported").
 */
export function webPushState(input: {
  supported: boolean;
  ios: boolean;
  standalone: boolean;
  permission: "default" | "granted" | "denied";
}): WebPushState {
  if (input.ios && !input.standalone) return "needs-home-screen";
  if (!input.supported) return "unsupported";
  return input.permission;
}

/** The server's base64url public key as bytes for `pushManager.subscribe({ applicationServerKey })`. */
export function urlBase64ToUint8Array(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
