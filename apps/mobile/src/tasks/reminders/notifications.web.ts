import type { PermissionState } from "./notificationLogic";
import type { PlannedNotification } from "./scheduler";

/** The web build never alerts: every function is a safe no-op (spec R5, R10). Reminders still sync through the API. */

/** Reported as denied so nothing asks for permission in a browser. */
export async function permissionState(): Promise<PermissionState> {
  return "denied";
}

export async function requestPermission(): Promise<PermissionState> {
  return "denied";
}

export async function applySchedule(_requests: PlannedNotification[]): Promise<void> {}

export async function registerPushToken(_authToken: string): Promise<void> {}

export async function clearNotificationsOnSignOut(_authToken: string | null): Promise<void> {}
