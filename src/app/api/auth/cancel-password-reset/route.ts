import { NextResponse, type NextRequest } from "next/server";
import { rejectCrossOriginRequest } from "@/lib/security/request-guards";
import {
  buildGateCookieOptions,
  PW_RESET_GATE_COOKIE,
} from "@/lib/security/auth-gates";

export async function POST(request: NextRequest) {
  const csrfDenied = rejectCrossOriginRequest(request);
  if (csrfDenied) return csrfDenied;

  const isSecure =
    request.nextUrl.protocol === "https:" ||
    process.env.NODE_ENV === "production";

  const res = NextResponse.json({ ok: true });
  res.cookies.set(
    PW_RESET_GATE_COOKIE,
    "",
    buildGateCookieOptions({ isSecure, maxAgeSeconds: 0 })
  );
  return res;
}
