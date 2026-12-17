import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { FRESH_AUTH_COOKIE_NAME } from "@/lib/auth/session-cookies";
import { BAN_CHECK_COOKIE } from "@/lib/security/ban-cookie";
import {
  resolveTrustedAppOrigin,
  sanitizeNextPath,
} from "@/lib/security/url-safety";

function resolveCallbackOrigin(request: Request): string {
  const configuredOrigin = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configuredOrigin) {
    return resolveTrustedAppOrigin(request.url, configuredOrigin);
  }
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const forwardedProto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  if (forwardedHost && process.env.NODE_ENV === "production") {
    return resolveTrustedAppOrigin(`${forwardedProto}://${forwardedHost}`);
  }
  return new URL(request.url).origin;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const origin = resolveCallbackOrigin(request);
  const code = searchParams.get("code");
  const next = sanitizeNextPath(searchParams.get("next"));

  if (code) {
    const supabase = await getSupabaseServerClient();
    if (supabase) {
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error && data.user) {
        const admin = getSupabaseAdminClient();
        const dbClient = admin ?? supabase;

        // Check if this Google / Email user is banned in profiles table
        const { data: profile } = await dbClient
          .from("profiles")
          .select("is_banned, full_name")
          .eq("id", data.user.id)
          .single();

        if (profile?.is_banned) {
          await supabase.auth.signOut();
          const bannedRedirect = NextResponse.redirect(
            `${origin}/login?error=account_banned`
          );
          bannedRedirect.cookies.delete(BAN_CHECK_COOKIE);
          bannedRedirect.cookies.delete(FRESH_AUTH_COOKIE_NAME);
          return bannedRedirect;
        }

        // Sync display name from Google OAuth metadata if profile only has email prefix
        const googleName =
          (data.user.user_metadata?.full_name as string | undefined) ??
          (data.user.user_metadata?.name as string | undefined);
        const emailPrefix = data.user.email?.split("@")[0] ?? "";
        if (
          admin &&
          googleName &&
          (!profile?.full_name || profile.full_name === emailPrefix)
        ) {
          await admin
            .from("profiles")
            .update({ full_name: googleName.trim().slice(0, 80) })
            .eq("id", data.user.id);
        }

        const successRedirect = NextResponse.redirect(`${origin}${next}`);
        // Short-lived one-time handoff cookie (45s) consumed immediately by SessionLifecycleGuard
        // so OAuth / email-verification / password-reset tabs establish their tab-scoped session.
        successRedirect.cookies.set(FRESH_AUTH_COOKIE_NAME, "1", {
          path: "/",
          sameSite: "lax",
          httpOnly: false,
          maxAge: 45,
          secure: origin.startsWith("https://"),
        });
        return successRedirect;
      }
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
}
