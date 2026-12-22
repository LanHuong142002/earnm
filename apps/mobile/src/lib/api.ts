import type { Language } from "../i18n";
import type { Project as ApiProject } from "../projects/api";
import { CLIENT_KIND } from "./client-kind";

export type User = {
  id: string;
  email: string;
  displayName: string;
  language: Language | null;
};

export type AuthResult = { token: string; user: User };

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  /** The server's human-readable message, when it sent one (used to find invalid fields). */
  readonly serverMessage: string | null;
  /** Extra fields the server sent with the error (`error.details`), e.g. the products that use an ingredient. */
  readonly details: Record<string, unknown> | null;

  constructor(code: string, status = 0, serverMessage: string | null = null, details: Record<string, unknown> | null = null) {
    super(code);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.serverMessage = serverMessage;
    this.details = details;
  }
}

const REQUEST_TIMEOUT_MS = 15_000;

type RequestOptions = { method?: string; body?: unknown; token?: string | null; headers?: Record<string, string> };

export async function request<T>(
  path: string,
  { method = "GET", body, token, headers: extraHeaders }: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = { ...extraHeaders };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  // The timer stays armed until the body has been read, so a stalled body cannot hang.
  try {
    let response: Response;
    try {
      response = await fetch(`${process.env.EXPO_PUBLIC_API_URL ?? ""}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch {
      throw new ApiError("network");
    }

    if (!response.ok) {
      let text: string;
      try {
        text = await response.text();
      } catch {
        throw new ApiError("network");
      }
      let code = "internal_error";
      let serverMessage: string | null = null;
      let details: Record<string, unknown> | null = null;
      try {
        const data = JSON.parse(text) as { error?: { code?: unknown; message?: unknown; details?: unknown } };
        const d = data?.error?.details;
        if (typeof d === "object" && d !== null && !Array.isArray(d)) details = d as Record<string, unknown>;
        if (typeof data?.error?.code === "string") code = data.error.code;
        if (typeof data?.error?.message === "string") serverMessage = data.error.message;
      } catch {
        // Non-JSON error body: keep the fallback code.
      }
      throw new ApiError(code, response.status, serverMessage, details);
    }

    if (response.status === 204) return undefined as T;
    let text: string;
    try {
      text = await response.text();
    } catch {
      throw new ApiError("network");
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new ApiError("internal_error", response.status);
    }
  } finally {
    clearTimeout(timer);
  }
}

export const signUp = (email: string, password: string, displayName: string) =>
  request<AuthResult>("/auth/sign-up", {
    method: "POST",
    body: { email, password, displayName, client: CLIENT_KIND },
  });

export const signIn = (email: string, password: string) =>
  request<AuthResult>("/auth/sign-in", { method: "POST", body: { email, password, client: CLIENT_KIND } });

export const signOut = (token: string) =>
  request<void>("/auth/sign-out", { method: "POST", token });

/** This phone's Expo push token once registered (R14); `listTasks` sends it so the server knows the phone synced. */
let pushToken: string | null = null;
export const getPushToken = () => pushToken;
export const setPushToken = (token: string | null) => {
  pushToken = token;
};

/** The header that tells the server which registered push token just synced, or nothing when there is none. */
export const pushTokenHeaders = (): Record<string, string> => (pushToken ? { "X-Push-Token": pushToken } : {});

/** The token now belongs to the signed-in person (the server moves it from anyone else). */
export const putPushToken = (token: string, pushTokenValue: string) =>
  request<void>("/me/push-token", { method: "PUT", body: { token: pushTokenValue }, token });

/** Takes this phone's token off the person (sign-out). */
export const deletePushToken = (token: string, pushTokenValue: string) =>
  request<void>("/me/push-token", { method: "DELETE", body: { token: pushTokenValue }, token });

/** The server's Web Push public key (base64url); a 404 means Web Push is off on the server. */
export const getWebPushKey = () => request<{ publicKey: string }>("/web-push/key");

/** Saves this browser's push subscription (`subscription.toJSON()`) for the signed-in person. */
export const putWebPushSubscription = (token: string, subscription: unknown) =>
  request<void>("/me/web-push", { method: "PUT", body: subscription, token });

/** Takes this browser's push subscription off the person (turn off, sign-out). */
export const deleteWebPushSubscription = (token: string, endpoint: string) =>
  request<void>("/me/web-push", { method: "DELETE", body: { endpoint }, token });

export const getMe = (token: string) => request<User>("/me", { token });

export const updateLanguage = (token: string, language: Language) =>
  request<User>("/me", { method: "PATCH", body: { language }, token });

export type MemberRole = "owner" | "member";

export type Member = {
  userId: string;
  displayName: string;
  role: MemberRole;
  joinedAt: string;
};

export type CreatedInvite = { id: string; code: string; expiresAt: string };

export type PendingInvite = {
  id: string;
  createdBy: { displayName: string } | null;
  createdAt: string;
  expiresAt: string;
};

const projectPath = (projectId: string) => `/projects/${encodeURIComponent(projectId)}`;

export const createInvite = (token: string, projectId: string) =>
  request<CreatedInvite>(`${projectPath(projectId)}/invites`, { method: "POST", token });

export const listInvites = (token: string, projectId: string) =>
  request<PendingInvite[]>(`${projectPath(projectId)}/invites`, { token });

export const revokeInvite = (token: string, projectId: string, inviteId: string) =>
  request<void>(`${projectPath(projectId)}/invites/${encodeURIComponent(inviteId)}`, {
    method: "DELETE",
    token,
  });

export const joinProject = (token: string, code: string) =>
  request<ApiProject>("/invites/join", { method: "POST", body: { code }, token });

export const listMembers = (token: string, projectId: string) =>
  request<Member[]>(`${projectPath(projectId)}/members`, { token });

export const setMemberRole = (
  token: string,
  projectId: string,
  userId: string,
  role: MemberRole,
) =>
  request<Member>(`${projectPath(projectId)}/members/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    body: { role },
    token,
  });

export const removeMember = (token: string, projectId: string, userId: string) =>
  request<void>(`${projectPath(projectId)}/members/${encodeURIComponent(userId)}`, {
    method: "DELETE",
    token,
  });

export const leaveProject = (token: string, projectId: string) =>
  request<void>(`${projectPath(projectId)}/leave`, { method: "POST", token });

/** The person's private calendar feed: whether it is on and since when (the link itself is not kept). */
export const getCalendarFeed = (token: string) =>
  request<unknown>("/me/calendar-feed", { token });

/** Turns the feed on, or replaces the link; the returned path is shown once. */
export const enableCalendarFeed = (token: string) =>
  request<unknown>("/me/calendar-feed", { method: "POST", token });

export const disableCalendarFeed = (token: string) =>
  request<void>("/me/calendar-feed", { method: "DELETE", token });
