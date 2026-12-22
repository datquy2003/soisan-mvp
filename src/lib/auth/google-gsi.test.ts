import { describe, expect, it } from "vitest";
import {
  buildGsiRenderOptions,
  computeGsiButtonWidth,
  createGoogleNoncePair,
  generateRawNonce,
  mapGoogleIdTokenError,
  resolveGoogleClientId,
  sha256Hex,
} from "./google-gsi";

describe("google-gsi helpers", () => {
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

  it("clamps GSI button pixel width with 20px iframe margin budget to prevent mobile overflow", () => {
    // Samsung Galaxy S22 (360px screen -> ~280px card inner width -> 260px button width)
    expect(computeGsiButtonWidth(280)).toBe(260);
    // Very narrow fallback
    expect(computeGsiButtonWidth(150)).toBe(200);
    // Desktop wide container
    expect(computeGsiButtonWidth(520)).toBe(360);
    // Invalid / zero measurements
    expect(computeGsiButtonWidth(0)).toBe(260);
    expect(computeGsiButtonWidth(Number.NaN)).toBe(260);
  });

  it("uses compact medium signin button on narrow mobile screens (<340px) and large buttons on wide screens", () => {
    const s22Dark = buildGsiRenderOptions(280, "login", true);
    expect(s22Dark.size).toBe("medium");
    expect(s22Dark.text).toBe("signin");
    expect(s22Dark.theme).toBe("filled_black");
    expect(s22Dark.width).toBe(260);

    const desktopLight = buildGsiRenderOptions(360, "signup", false);
    expect(desktopLight.size).toBe("large");
    expect(desktopLight.text).toBe("signup_with");
    expect(desktopLight.theme).toBe("outline");
    expect(desktopLight.width).toBe(340);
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
