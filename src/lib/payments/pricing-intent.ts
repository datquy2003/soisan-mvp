import type { BillingCycleMonths, PaidPlanCode } from "@/lib/db/types";
import { BILLING_CYCLES } from "@/lib/payments/vietqr";
import { sanitizeNextPath } from "@/lib/security/url-safety";

export interface PricingAuthIntent {
  plan: PaidPlanCode;
  months: BillingCycleMonths;
}

const DISALLOWED_POST_LOGIN_PREFIXES = [
  "/login",
  "/auth/",
  "/banned",
  "/reset-password",
  "/link-expired",
];

/**
 * Builds the canonical internal return URL to `/pricing` preserving the
 * plan and billing cycle the guest clicked before authenticating.
 */
export function buildPricingReturnPath(
  plan: PaidPlanCode,
  months: BillingCycleMonths
): string {
  return `/pricing?plan=${plan}&months=${months}`;
}

/**
 * Builds the `/login` href for the Guest Pricing Auth Modal, opening either
 * the "Đăng nhập" or "Đăng ký mới" tab and preserving safe return-to-pricing intent.
 */
export function buildLoginHrefForPricingIntent(
  mode: "login" | "signup",
  plan: PaidPlanCode,
  months: BillingCycleMonths
): string {
  const nextPath = buildPricingReturnPath(plan, months);
  return `/login?mode=${mode}&next=${encodeURIComponent(nextPath)}`;
}

/**
 * Safely parses `?plan=pro|agency&months=1|3|6|12` from a URL query string.
 * Invalid or tampered parameters are cleanly ignored (`null`).
 */
export function parsePricingIntentFromSearch(search: string): {
  plan: PaidPlanCode | null;
  months: BillingCycleMonths | null;
} {
  const params = new URLSearchParams(search);
  const rawPlan = params.get("plan")?.trim().toLowerCase();
  const plan: PaidPlanCode | null =
    rawPlan === "pro" || rawPlan === "agency" ? rawPlan : null;

  const rawMonths = Number(params.get("months"));
  const months: BillingCycleMonths | null = BILLING_CYCLES.includes(
    rawMonths as BillingCycleMonths
  )
    ? (rawMonths as BillingCycleMonths)
    : null;

  return { plan, months };
}

/**
 * Resolves a strictly safe internal post-login redirect path.
 * - Blocks open redirects (`//evil.com`, `https://evil.com`, `/\evil.com`)
 * - Blocks auth/error loops (`/login`, `/auth/*`, `/banned`, `/reset-password`, `/link-expired`)
 * - Falls back cleanly to `/dashboard`.
 */
export function resolveSafePostLoginRedirect(
  rawNext: string | null | undefined
): string {
  const sanitized = sanitizeNextPath(rawNext?.trim());
  const pathname = (sanitized.split("?")[0] || "/").toLowerCase();
  for (const prefix of DISALLOWED_POST_LOGIN_PREFIXES) {
    if (pathname === prefix || pathname.startsWith(prefix)) {
      return "/dashboard";
    }
  }
  return sanitized;
}
