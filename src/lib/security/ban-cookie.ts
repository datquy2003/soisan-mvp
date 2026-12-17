export const BAN_CHECK_COOKIE = "soisan_mw_ok";
export const BAN_CHECK_TTL_MS = 45_000;
export const BAN_CHECK_MAX_FUTURE_SKEW_MS = 5_000;

/**
 * Returns a server-only secret for signing the short-lived middleware ban-check cache cookie.
 * Never falls back to NEXT_PUBLIC_* keys; returns null when no server secret exists
 * (in which case middleware skips caching and verifies directly against Postgres).
 */
export function getBanCookieSecret(): string | null {
  const secret =
    process.env.BAN_COOKIE_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    "";
  return secret.length >= 16 ? secret : null;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hmacSha256Hex(payload: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuffer = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(payload)
  );
  return bytesToHex(new Uint8Array(sigBuffer));
}

/**
 * Produces an HMAC-SHA256 signed ban-check cache token: `<userId>.<issuedAtMs>.<hexSig>`.
 * Edge-runtime and Node.js compatible (Web Crypto API only).
 */
export async function signBanCheckToken(
  userId: string,
  issuedAtMs: number,
  secret: string
): Promise<string> {
  const ts = Math.floor(issuedAtMs);
  const payload = `soisan_mw_ok:v1:${userId}:${ts}`;
  const sig = await hmacSha256Hex(payload, secret);
  return `${userId}.${ts}.${sig}`;
}

/**
 * Verifies an HMAC-SHA256 signed ban-check token.
 * Rejects tampered tokens, wrong user IDs, expired tokens, AND future-dated timestamps.
 */
export async function verifyBanCheckToken(params: {
  token: string | undefined;
  expectedUserId: string;
  nowMs: number;
  secret: string | null;
  ttlMs?: number;
}): Promise<boolean> {
  const {
    token,
    expectedUserId,
    nowMs,
    secret,
    ttlMs = BAN_CHECK_TTL_MS,
  } = params;

  if (!token || !secret || !expectedUserId) return false;

  const parts = token.split(".");
  if (parts.length !== 3) return false;

  const [uid, tsStr, sig] = parts;
  if (uid !== expectedUserId) return false;
  if (!/^\d{10,16}$/.test(tsStr) || !/^[0-9a-f]{64}$/i.test(sig)) {
    return false;
  }

  const issuedAtMs = Number(tsStr);
  if (!Number.isSafeInteger(issuedAtMs)) return false;

  // Reject future-dated timestamps (prevents clock-skew / far-future bypass)
  if (issuedAtMs > nowMs + BAN_CHECK_MAX_FUTURE_SKEW_MS) return false;

  // Reject expired tokens
  if (nowMs - issuedAtMs >= ttlMs) return false;

  const expectedSig = await hmacSha256Hex(
    `soisan_mw_ok:v1:${uid}:${issuedAtMs}`,
    secret
  );
  return timingSafeEqualHex(sig.toLowerCase(), expectedSig);
}
