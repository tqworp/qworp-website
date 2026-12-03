// PR-136: headers for the dashboard and its sign-in routes, and the rolling (idle) session refresh. The page itself
// verifies the session again (the proxy is only an optimistic layer, per Next's guidance).
import { NextRequest, NextResponse } from "next/server";
import { ABSOLUTE_SECONDS, SESSION_COOKIE } from "@/lib/dash/config";
import { issue, sessionCookie, verify } from "@/lib/dash/session";

export async function proxy(req: NextRequest) {
  const res = NextResponse.next();
  res.headers.set("cache-control", "no-store");
  res.headers.set("x-robots-tag", "noindex, nofollow");
  res.headers.set("strict-transport-security", "max-age=63072000; includeSubDomains; preload");
  res.headers.set("referrer-policy", "no-referrer");
  res.headers.set("x-frame-options", "DENY");
  const secret = process.env.DASH_SESSION_SECRET;
  if (secret && req.nextUrl.pathname.startsWith("/dashboard")) {
    const now = Math.floor(Date.now() / 1000);
    const s = await verify(secret, req.cookies.get(SESSION_COOKIE)?.value, now);
    if (s) res.cookies.set(sessionCookie(await issue(secret, s.iat, now), Math.max(0, s.iat + ABSOLUTE_SECONDS - now)));
  }
  return res;
}

export const config = { matcher: ["/dashboard/:path*", "/api/auth/:path*"] };
