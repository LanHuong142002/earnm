import { describe, expect, it } from "vitest";

import { isIos, isStandalone, urlBase64ToUint8Array, webPushState, webPushSupported } from "./webPushState";

describe("webPushSupported", () => {
  it("needs the service worker, push manager and notification APIs", () => {
    expect(webPushSupported({ serviceWorker: true, pushManager: true, notification: true })).toBe(true);
    expect(webPushSupported({ serviceWorker: false, pushManager: true, notification: true })).toBe(false);
    expect(webPushSupported({ serviceWorker: true, pushManager: false, notification: true })).toBe(false);
    expect(webPushSupported({ serviceWorker: true, pushManager: true, notification: false })).toBe(false);
  });
});

describe("isIos", () => {
  it("spots iPhone and iPad, including iPadOS that reports itself as a Mac", () => {
    expect(isIos("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", "iPhone", 5)).toBe(true);
    expect(isIos("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)", "iPad", 5)).toBe(true);
    expect(isIos("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 5)).toBe(true);
  });
  it("is false for a desktop Mac and Android", () => {
    expect(isIos("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 0)).toBe(false);
    expect(isIos("Mozilla/5.0 (Linux; Android 14)", "Linux armv8l", 5)).toBe(false);
  });
});

describe("isStandalone", () => {
  it("is true from navigator.standalone or the display-mode media query", () => {
    expect(isStandalone({ navigatorStandalone: true, displayModeStandalone: false })).toBe(true);
    expect(isStandalone({ navigatorStandalone: false, displayModeStandalone: true })).toBe(true);
    expect(isStandalone({ navigatorStandalone: undefined, displayModeStandalone: false })).toBe(false);
  });
});

describe("webPushState", () => {
  const base = { supported: true, ios: false, standalone: false, permission: "default" as const };
  it("is unsupported when the browser lacks the APIs and is not an iPhone in Safari", () => {
    expect(webPushState({ ...base, supported: false })).toBe("unsupported");
  });
  it("asks an iPhone in a Safari tab to add earnm to the Home Screen first", () => {
    expect(webPushState({ ...base, supported: false, ios: true })).toBe("needs-home-screen");
    expect(webPushState({ ...base, ios: true })).toBe("needs-home-screen");
  });
  it("maps the permission once the app can notify", () => {
    expect(webPushState(base)).toBe("default");
    expect(webPushState({ ...base, permission: "granted" })).toBe("granted");
    expect(webPushState({ ...base, permission: "denied" })).toBe("denied");
    expect(webPushState({ ...base, ios: true, standalone: true, permission: "granted" })).toBe("granted");
  });
});

describe("urlBase64ToUint8Array", () => {
  it("decodes base64url without padding", () => {
    expect(Array.from(urlBase64ToUint8Array("AQID"))).toEqual([1, 2, 3]);
    expect(Array.from(urlBase64ToUint8Array("-_8"))).toEqual([251, 255]);
  });
});
