import { createECDH } from "node:crypto";

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export type Config = {
  databaseUrl: string;
  trustProxy: number;
  internalSecret: string;
  port: number;
  /** Where an invitee installs the app; null when not configured. Always https. */
  inviteInstallUrl: string | null;
  /** Optional separate key for invite codes; null means they use INTERNAL_SECRET. */
  inviteCodeKey: string | null;
  /** Cloudinary account for photos; null (photos off) unless all three variables are set. */
  cloudinary: { cloudName: string; apiKey: string; apiSecret: string } | null;
  /** Optional Expo access token for push sending (only needed when Expo enhanced security is on). */
  expoAccessToken: string | null;
  /** Browser origins allowed to call the API (exact match). Empty means no cross-origin access. */
  webOrigins: string[];
  /** VAPID keys for Web Push; null (web push off) unless all three variables are set. */
  webPush: { publicKey: string; privateKey: string; subject: string } | null;
};

const MIN_SECRET_LENGTH = 32;

/** Decodes base64url (no padding); null when it is not that. */
function decodeBase64Url(value: string): Buffer | null {
  return /^[A-Za-z0-9_-]+$/.test(value) ? Buffer.from(value, "base64url") : null;
}

function loadWebPush(env: Record<string, string | undefined>): Config["webPush"] {
  const names = ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"] as const;
  const [publicKey, privateKey, subject] = names.map((n) => env[n] ?? "") as [string, string, string];
  const missing = names.filter((_, i) => [publicKey, privateKey, subject][i] === "");
  if (missing.length === names.length) return null;
  if (missing.length > 0) {
    throw new ConfigError(`${missing.join(", ")} must be set together with the other VAPID variables (or leave all three empty).`);
  }
  const pub = decodeBase64Url(publicKey);
  if (!pub || pub.length !== 65 || pub[0] !== 4) {
    throw new ConfigError("VAPID_PUBLIC_KEY must be a base64url P-256 public key (65 bytes).");
  }
  const priv = decodeBase64Url(privateKey);
  if (!priv || priv.length !== 32) {
    throw new ConfigError("VAPID_PRIVATE_KEY must be a base64url P-256 private key (32 bytes).");
  }
  let derived: Buffer | null = null;
  try {
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(priv);
    derived = ecdh.getPublicKey();
  } catch {
    derived = null;
  }
  if (!derived || !derived.equals(pub)) {
    throw new ConfigError("VAPID_PRIVATE_KEY does not match VAPID_PUBLIC_KEY.");
  }
  if (!/^(mailto:|https:\/\/)\S+$/.test(subject)) {
    throw new ConfigError("VAPID_SUBJECT must start with mailto: or https://.");
  }
  return { publicKey, privateKey, subject };
}

/** Error messages name the variable only; they never include a value. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const databaseUrl = env["DATABASE_URL"];
  if (!databaseUrl) {
    throw new ConfigError("DATABASE_URL is not set.");
  }

  const trustProxyRaw = env["TRUST_PROXY"] ?? "0";
  if (!/^\d+$/.test(trustProxyRaw)) {
    throw new ConfigError(
      "TRUST_PROXY must be a non-negative integer (the number of proxy hops).",
    );
  }

  const internalSecret = env["INTERNAL_SECRET"];
  if (!internalSecret) {
    throw new ConfigError("INTERNAL_SECRET is not set.");
  }
  if (internalSecret.length < MIN_SECRET_LENGTH) {
    throw new ConfigError(
      `INTERNAL_SECRET must be at least ${MIN_SECRET_LENGTH} characters.`,
    );
  }

  if (/\s/.test(internalSecret)) {
    throw new ConfigError("INTERNAL_SECRET must not contain spaces or line breaks.");
  }

  const inviteInstallRaw = env["INVITE_INSTALL_URL"] ?? "";
  let inviteInstallUrl: string | null = null;
  if (inviteInstallRaw !== "") {
    let parsed: URL | null = null;
    try {
      parsed = new URL(inviteInstallRaw);
    } catch {
      parsed = null;
    }
    if (!parsed || parsed.protocol !== "https:") {
      throw new ConfigError("INVITE_INSTALL_URL must be a valid https:// URL.");
    }
    inviteInstallUrl = inviteInstallRaw;
  }

  const inviteCodeKeyRaw = env["INVITE_CODE_KEY"] ?? "";
  let inviteCodeKey: string | null = null;
  if (inviteCodeKeyRaw !== "") {
    if (inviteCodeKeyRaw.length < MIN_SECRET_LENGTH) {
      throw new ConfigError(`INVITE_CODE_KEY must be at least ${MIN_SECRET_LENGTH} characters.`);
    }
    if (/\s/.test(inviteCodeKeyRaw)) {
      throw new ConfigError("INVITE_CODE_KEY must not contain spaces or line breaks.");
    }
    inviteCodeKey = inviteCodeKeyRaw;
  }

  const cloudName = env["CLOUDINARY_CLOUD_NAME"] ?? "";
  const apiKey = env["CLOUDINARY_API_KEY"] ?? "";
  const apiSecret = env["CLOUDINARY_API_SECRET"] ?? "";
  const cloudinary =
    cloudName !== "" && apiKey !== "" && apiSecret !== "" ? { cloudName, apiKey, apiSecret } : null;

  const webOrigins = (env["WEB_ORIGINS"] ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter((o) => o !== "");
  for (const entry of webOrigins) {
    let origin: string | null;
    try {
      const u = new URL(entry);
      origin = u.protocol === "http:" || u.protocol === "https:" ? u.origin : null;
    } catch {
      origin = null;
    }
    if (origin !== entry) {
      throw new ConfigError(
        `WEB_ORIGINS entry "${entry}" must be an origin like https://app.example.com (http(s) scheme, no path or trailing slash).`,
      );
    }
  }

  return {
    databaseUrl,
    trustProxy: Number(trustProxyRaw),
    internalSecret,
    port: Number(env["PORT"] ?? 3000),
    inviteInstallUrl,
    inviteCodeKey,
    cloudinary,
    expoAccessToken: (env["EXPO_ACCESS_TOKEN"] ?? "") === "" ? null : (env["EXPO_ACCESS_TOKEN"] ?? null),
    webOrigins,
    webPush: loadWebPush(env),
  };
}
