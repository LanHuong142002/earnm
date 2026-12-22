import type { Language } from "../i18n";

// Web keeps the session in localStorage; the user can bound its lifetime server-side (30 days).
const TOKEN_KEY = "session_token";
const USER_ID_KEY = "session_user_id";
const LANGUAGE_KEY = "language_choice";
const PENDING_KEY = "language_pending_sync";

const read = async (key: string): Promise<string | null> => window.localStorage.getItem(key);
const write = async (key: string, value: string): Promise<void> => window.localStorage.setItem(key, value);
const remove = async (key: string): Promise<void> => window.localStorage.removeItem(key);

export const getToken = () => read(TOKEN_KEY);
export const saveToken = (token: string) => write(TOKEN_KEY, token);
export const deleteToken = () => remove(TOKEN_KEY);

export const getStoredUserId = () => read(USER_ID_KEY);
export const saveStoredUserId = (id: string) => write(USER_ID_KEY, id);
export const deleteStoredUserId = () => remove(USER_ID_KEY);

export async function getLanguageChoice(): Promise<Language | null> {
  const value = await read(LANGUAGE_KEY);
  return value === "vi" || value === "en" ? value : null;
}
export const saveLanguageChoice = (lang: Language) => write(LANGUAGE_KEY, lang);
export const deleteLanguageChoice = () => remove(LANGUAGE_KEY);

export async function getLanguagePendingSync(): Promise<boolean> {
  return (await read(PENDING_KEY)) === "1";
}
export const saveLanguagePendingSync = () => write(PENDING_KEY, "1");
export const deleteLanguagePendingSync = () => remove(PENDING_KEY);

// No Keychain on the web, so there is nothing left over from a deleted app to clear.
export async function clearKeychainOnFreshInstall(): Promise<void> {}
