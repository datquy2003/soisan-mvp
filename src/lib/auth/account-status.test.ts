import { describe, it, expect } from "vitest";
import {
  classifyAccountAuthState,
  extractAuthProviders,
  getAccountGuidance,
} from "./account-status";

describe("extractAuthProviders", () => {
  it("merges and deduplicates providers from identities and app_metadata", () => {
    const providers = extractAuthProviders({
      identities: [{ provider: "Google" }, { provider: "email" }],
      appMetadataProviders: ["google", "EMAIL"],
      appMetadataProvider: "email",
    });
    expect(providers.sort()).toEqual(["email", "google"]);
  });
});

describe("classifyAccountAuthState", () => {
  it("classifies non-existent account as not_found", () => {
    expect(classifyAccountAuthState({ exists: false })).toBe("not_found");
  });

  it("prioritizes banned status over all other states", () => {
    expect(
      classifyAccountAuthState({
        exists: true,
        isBanned: true,
        emailConfirmedAt: "2026-12-01T00:00:00Z",
        providers: ["google", "email"],
      })
    ).toBe("banned");
  });

  it("classifies Google-only account accurately", () => {
    expect(
      classifyAccountAuthState({
        exists: true,
        emailConfirmedAt: "2026-12-01T00:00:00Z",
        providers: ["google"],
      })
    ).toBe("exists_google_only");
  });

  it("classifies linked Email + Google account accurately", () => {
    expect(
      classifyAccountAuthState({
        exists: true,
        emailConfirmedAt: "2026-12-01T00:00:00Z",
        providers: ["email", "google"],
      })
    ).toBe("exists_linked_both");
  });

  it("distinguishes unverified vs verified email/password accounts", () => {
    expect(
      classifyAccountAuthState({
        exists: true,
        emailConfirmedAt: null,
        providers: ["email"],
      })
    ).toBe("exists_email_unverified");

    expect(
      classifyAccountAuthState({
        exists: true,
        emailConfirmedAt: "2026-12-04T10:00:00Z",
        providers: ["email"],
      })
    ).toBe("exists_email_verified");
  });
});

describe("getAccountGuidance", () => {
  it("blocks duplicate signup for Google-only Gmail with 1-click Google action", () => {
    const g = getAccountGuidance("exists_google_only", "signup");
    expect(g).not.toBeNull();
    expect(g?.suggestedAction).toBe("google_signin");
    expect(g?.message).toContain("đã tồn tại");
  });

  it("blocks duplicate signup for existing verified Email account", () => {
    const g = getAccountGuidance("exists_email_verified", "signup");
    expect(g?.suggestedAction).toBe("switch_login");
    expect(g?.message).toContain("đã được đăng ký");
  });

  it("blocks duplicate signup for unverified Email account and offers resend verification", () => {
    const g = getAccountGuidance("exists_email_unverified", "signup");
    expect(g?.suggestedAction).toBe("resend_verification");
    expect(g?.message).toContain("CHƯA xác minh");
  });

  it("returns null on signup when email is brand new", () => {
    expect(getAccountGuidance("not_found", "signup")).toBeNull();
  });

  it("guides Google-only user who tries typing a password on login screen", () => {
    const g = getAccountGuidance("exists_google_only", "login_failed");
    expect(g?.suggestedAction).toBe("google_signin");
    expect(g?.message).toContain("chưa đặt mật khẩu riêng");
  });

  it("never renders guillemet quotes (« ») in any account guidance copy", () => {
    const statuses = [
      "not_found",
      "banned",
      "exists_google_only",
      "exists_email_unverified",
      "exists_email_verified",
      "exists_linked_both",
    ] as const;
    for (const status of statuses) {
      for (const intent of ["signup", "login_failed"] as const) {
        const g = getAccountGuidance(status, intent);
        if (g) {
          expect(g.message).not.toMatch(/[«»]/);
        }
      }
    }
  });
});
