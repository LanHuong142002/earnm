import type { AuthStatus, ProfileStatus } from "../auth/AuthProvider";

// Not somewhere to return to: home is where sign-in lands anyway, and the other two are the sign-in screens.
const IGNORED = ["/", "/sign-in", "/sign-up"];

/**
 * The path if it is a page of this app, else null. Only a relative path with a single leading "/":
 * browsers read "\" as "/" and drop tabs and newlines, so either could turn it into another site.
 */
export function safeReturnPath(path: unknown): string | null {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) return null;
  if (/[\\\u0000-\u001f]/.test(path)) return null;
  return IGNORED.includes(path.split(/[?#]/)[0] ?? "") ? null : path;
}

/**
 * Where to go right after a sign-in that followed being signed out: the page the person was sent away from,
 * else a clean "/" (the router would otherwise keep the previous route's params as a query string on "/").
 */
export function postSignInTarget(returnPath: string | null): string {
  return returnPath ?? "/";
}

/**
 * Keeps the URL the app was opened at until it is known whether the person is signed in. Call it on every
 * auth change; it returns the path to go to once, after a sign-in that followed being signed out.
 */
export function createReturnTracker(launchPath: string | null) {
  let pending = safeReturnPath(launchPath);
  let signedOut = false;
  return (status: AuthStatus, profileStatus: ProfileStatus): string | null => {
    if (status === "signedOut") signedOut = true;
    if (status !== "signedIn") return null;
    // A restored session can still be rejected while its profile loads; keep the path until then.
    if (!signedOut && profileStatus === "loading") return null;
    const path = signedOut ? pending : null;
    pending = null;
    return path;
  };
}
