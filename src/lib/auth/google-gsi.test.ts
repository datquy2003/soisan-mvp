import { describe, expect, it } from "vitest";
import {
  buildGoogleOidcAuthorizeUrl,
  createGoogleNoncePair,
  generateRawNonce,
  getGoogleButtonLabel,
  GOOGLE_CALLBACK_PATH,
  GOOGLE_OIDC_MAX_AGE_MS,
  mapGoogleIdTokenError,
  parseGoogleOidcHashFragment,
  resolveGoogleClientId,
  sha256Hex,
  validateGoogleOidcCallback,
} from "./google-gsi";

describe("google-gsi / direct OIDC helpers", () => {
  it("returns exact requested Vietnamese labels for login and signup tabs", () => {
    expect(getGoogleButtonLabel("login")).toBe("Đăng nhập nhanh với Google");
    expect(getGoogleButtonLabel("signup")).toBe("Đăng ký nhanh với Google");
  });

  it("validates public Google OAuth Web Client IDs and rejects invalid values", () => {
    expect(
      resolveGoogleClientId(
        "  211786431895-fb4uoj9e3a52j9iplfso3ssooinickmm.apps.googleusercontent.com  "
      )
    ).toBe(
      "211786431895-fb4uoj9e3a52j9iplfso3ssooinickmm.apps.googleusercontent.com"
    );
    expect(resolveGoogleClientId("")).toBeNull();
    expect(resolveGoogleClientId(undefined)).toBeNull();
    expect(resolveGoogleClientId("not-a-google-client-id")).toBeNull();
    expect(
      resolveGoogleClientId("evil.com/path.apps.googleusercontent.com")
    ).toBeNull();
    expect(
      resolveGoogleClientId("abc def.apps.googleusercontent.com")
    ).toBeNull();
  });

  it("builds direct Google OIDC authorize URL targeting custom domain /auth/google-callback", () => {
    const authUrl = buildGoogleOidcAuthorizeUrl({
      clientId:
        "211786431895-fb4uoj9e3a52j9iplfso3ssooinickmm.apps.googleusercontent.com",
      origin: "https://soisan.io.vn/",
      hashedNonce: "a".repeat(64),
      state: "b".repeat(48),
    });

    const parsed = new URL(authUrl);
    expect(parsed.origin + parsed.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth"
    );
    expect(parsed.searchParams.get("redirect_uri")).toBe(
      `https://soisan.io.vn${GOOGLE_CALLBACK_PATH}`
    );
    expect(parsed.searchParams.get("response_type")).toBe("id_token");
    expect(parsed.searchParams.get("scope")).toBe("openid email profile");
    expect(parsed.searchParams.get("nonce")).toBe("a".repeat(64));
    expect(parsed.searchParams.get("state")).toBe("b".repeat(48));
    expect(parsed.searchParams.get("prompt")).toBe("select_account");
  });

  it("parses and validates Google OIDC callback fragments while blocking CSRF state mismatch and expiry", () => {
    const validJwt = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjMifQ.sig_part";
    const now = 1_800_000_000_000;
    const stored = {
      state: "state-token-123456",
      rawNonce: "raw-nonce-abcdef",
      createdAt: now - 30_000,
    };

    const parsedOk = parseGoogleOidcHashFragment(
      `#id_token=${validJwt}&state=state-token-123456`
    );
    expect(
      validateGoogleOidcCallback({ parsed: parsedOk, stored, nowMs: now })
    ).toEqual({
      ok: true,
      idToken: validJwt,
      rawNonce: "raw-nonce-abcdef",
    });

    // User clicked cancel
    const cancelled = validateGoogleOidcCallback({
      parsed: parseGoogleOidcHashFragment("#error=access_denied"),
      stored,
      nowMs: now,
    });
    expect(cancelled.ok).toBe(false);
    if (!cancelled.ok) expect(cancelled.code).toBe("google_cancelled");

    // CSRF state mismatch
    const mismatch = validateGoogleOidcCallback({
      parsed: parseGoogleOidcHashFragment(`#id_token=${validJwt}&state=wrong`),
      stored,
      nowMs: now,
    });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(mismatch.code).toBe("google_state_mismatch");

    // Expired stored state
    const expired = validateGoogleOidcCallback({
      parsed: parsedOk,
      stored: { ...stored, createdAt: now - GOOGLE_OIDC_MAX_AGE_MS - 1 },
      nowMs: now,
    });
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.code).toBe("google_state_expired");

    // Malformed non-JWT id_token
    const badJwt = validateGoogleOidcCallback({
      parsed: parseGoogleOidcHashFragment(
        "#id_token=not-a-jwt&state=state-token-123456"
      ),
      stored,
      nowMs: now,
    });
    expect(badJwt.ok).toBe(false);
    if (!badJwt.ok) expect(badJwt.code).toBe("google_token_invalid");
  });

  it("generates cryptographically random SHA-256 hex nonce pairs matching Supabase signInWithIdToken", async () => {
    const pairA = await createGoogleNoncePair();
    const pairB = await createGoogleNoncePair();

    expect(pairA.rawNonce).toMatch(/^[0-9a-f]{64}$/);
    expect(pairA.hashedNonce).toMatch(/^[0-9a-f]{64}$/);
    expect(pairA.rawNonce).not.toBe(pairA.hashedNonce);
    expect(pairA.rawNonce).not.toBe(pairB.rawNonce);

    // Known SHA-256 vector verification
    const expected = await sha256Hex("abc");
    expect(expected).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    expect(await sha256Hex(pairA.rawNonce)).toBe(pairA.hashedNonce);

    // Minimum entropy floor
    expect(generateRawNonce(4)).toMatch(/^[0-9a-f]{32}$/);
  });

  it("maps Supabase signInWithIdToken errors into user-friendly Vietnamese messages", () => {
    expect(mapGoogleIdTokenError("User is banned")).toContain(
      "support@soisan.io.vn"
    );
    expect(mapGoogleIdTokenError("Provider is not enabled")).toContain(
      "Supabase Dashboard"
    );
    expect(
      mapGoogleIdTokenError("Passed nonce and nonce in id_token mismatch")
    ).toContain("hết hạn");
    expect(
      mapGoogleIdTokenError("Unacceptable audience in id_token")
    ).toContain("Google Client ID");
  });
});
