import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { toSessionCookieOptions } from "@/lib/auth/session-cookies";

const BAN_CHECK_COOKIE = "soisan_mw_ok";
const BAN_CHECK_TTL_MS = 45_000;

export async function middleware(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.next();
  }

  const pathname = request.nextUrl.pathname;
  const isApiRoute = pathname.startsWith("/api/");
  const isAdminRoute = pathname.startsWith("/admin");

  // Fast-path for unauthenticated visitors: if no Supabase auth cookie is present,
  // avoid unnecessary network roundtrips to Supabase Auth & Postgres (~0ms latency!).
  const hasSbCookie = request.cookies
    .getAll()
    .some((c) => c.name.startsWith("sb-"));

  if (!hasSbCookie) {
    if (isAdminRoute) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.next();
  }

  // API routes enforce authentication, ban checks, and RLS/service-role guards directly
  if (isApiRoute) {
    return NextResponse.next();
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(
              name,
              value,
              toSessionCookieOptions(value, options)
            )
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isAuthBypassPath =
    pathname.startsWith("/banned") ||
    pathname.startsWith("/auth/") ||
    pathname.startsWith("/login") ||
    pathname.startsWith("/reset-password");

  if (user) {
    // Always perform a live DB verification on /admin; on normal pages, reuse 45s cached ban check
    const cachedStamp = request.cookies.get(BAN_CHECK_COOKIE)?.value ?? "";
    const [stampedUid, stampedTsStr] = cachedStamp.split(":");
    const stampedTs = Number(stampedTsStr) || 0;
    const hasFreshNormalCheck =
      !isAdminRoute &&
      stampedUid === user.id &&
      Date.now() - stampedTs < BAN_CHECK_TTL_MS;

    if (!hasFreshNormalCheck) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("role, is_banned")
        .eq("id", user.id)
        .single();

      if (profile?.is_banned && !isAuthBypassPath) {
        const bannedUrl = request.nextUrl.clone();
        bannedUrl.pathname = "/banned";
        const redirectRes = NextResponse.redirect(bannedUrl);
        redirectRes.cookies.delete(BAN_CHECK_COOKIE);
        return redirectRes;
      }

      if (isAdminRoute && profile?.role !== "superadmin") {
        const homeUrl = request.nextUrl.clone();
        homeUrl.pathname = "/dashboard";
        return NextResponse.redirect(homeUrl);
      }

      if (!profile?.is_banned) {
        supabaseResponse.cookies.set(
          BAN_CHECK_COOKIE,
          `${user.id}:${Date.now()}`,
          {
            httpOnly: true,
            sameSite: "lax",
            path: "/",
          }
        );
      }
    }
  } else if (isAdminRoute) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    return NextResponse.redirect(loginUrl);
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
