import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { computeAvatarVersionHash } from "@/lib/security/auth-gates";
import { MAX_AVATAR_DATA_URL_LENGTH } from "@/lib/profile/validation";

const SAFE_DATA_IMAGE_RE = /^data:image\/(webp|jpeg|jpg|png);base64,([A-Za-z0-9+/=]+)$/i;

export async function GET(request: Request) {
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return new NextResponse(null, {
      status: 503,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return new NextResponse(null, {
      status: 401,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const admin = getSupabaseAdminClient();
  const db = admin ?? supabase;

  const { data: profileRow } = await db
    .from("profiles")
    .select("avatar_url, is_banned")
    .eq("id", user.id)
    .maybeSingle();

  if (profileRow?.is_banned) {
    return new NextResponse(null, {
      status: 403,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const rawAvatar =
    typeof profileRow?.avatar_url === "string"
      ? profileRow.avatar_url.trim()
      : "";

  if (!rawAvatar || rawAvatar.length > MAX_AVATAR_DATA_URL_LENGTH) {
    return new NextResponse(null, {
      status: 404,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const match = rawAvatar.match(SAFE_DATA_IMAGE_RE);
  if (!match) {
    return new NextResponse(null, {
      status: 404,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const subtype = match[1].toLowerCase() === "jpg" ? "jpeg" : match[1].toLowerCase();
  const bytes = Buffer.from(match[2], "base64");
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_AVATAR_DATA_URL_LENGTH) {
    return new NextResponse(null, {
      status: 404,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const expectedVersion = computeAvatarVersionHash(user.id, rawAvatar);
  const requestedVersion = new URL(request.url).searchParams.get("v");
  const isImmutableMatch = requestedVersion === expectedVersion;
  const etag = `"avt-${expectedVersion}"`;

  // Note: Omit `Vary: Cookie` here! `Cache-Control: private` already isolates to this browser,
  // and `?v=<hash>` is uniquely salted with `user.id` + image content — keeping `Vary: Cookie`
  // caused browsers to invalidate cached avatars on every F5 whenever middleware refreshed `soisan_hdr_v1`!
  const cacheControl = isImmutableMatch
    ? "private, max-age=31536000, immutable"
    : "private, no-store";

  if (isImmutableMatch && request.headers.get("if-none-match") === etag) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        ETag: etag,
        "Cache-Control": cacheControl,
      },
    });
  }

  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": `image/${subtype}`,
      "Content-Length": String(bytes.byteLength),
      "X-Content-Type-Options": "nosniff",
      ETag: etag,
      "Cache-Control": cacheControl,
    },
  });
}
