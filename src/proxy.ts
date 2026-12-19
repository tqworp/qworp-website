// PR-136: the dashboard's gate in front of the page (the page verifies the session again; this layer is optimistic, as
// Next's guidance says). Signed out: /dashboard is rewritten to a path that does not exist, so the visitor gets the
// site's ordinary 404 -- same body, same headers -- and no sign that the page exists. Signed in: the 24-hour session
// (PR-158) is re-sent with its remaining lifetime and the response is marked never-cache, never-index.
import { NextRequest, NextResponse } from "next/server";
import { ABSOLUTE_SECONDS, SESSION_COOKIE } from "@/lib/dash/config";
import { issue, sessionCookie, verify } from "@/lib/dash/session";

const NOWHERE = "/__no-such-page__";

function guard(res: NextResponse) {
  res.headers.set("cache-control", "private, no-store, max-age=0");
  res.headers.set("x-robots-tag", "noindex, nofollow, noarchive");
  res.headers.set("strict-transport-security", "max-age=63072000; includeSubDomains; preload");
  // PR-159: same-origin, not no-referrer. Under no-referrer a browser sends "Origin: null" on the page's own form POSTs
  // (Fetch spec), so the switch and Cancel routes' origin check refused every toggle with the 404. same-origin still
  // sends nothing to another site (Google's sign-in gets no Referer) and lets the browser send this site's Origin.
  res.headers.set("referrer-policy", "same-origin");
  res.headers.set("x-frame-options", "DENY");
  return res;
}

export async function proxy(req: NextRequest) {
  const secret = process.env.DASH_SESSION_SECRET;
  if (req.nextUrl.pathname.startsWith("/api/auth/")) return guard(NextResponse.next());
  const now = Math.floor(Date.now() / 1000);
  const s = secret ? await verify(secret, req.cookies.get(SESSION_COOKIE)?.value, now) : null;
  if (!s) return NextResponse.rewrite(new URL(NOWHERE, req.url));
  const res = guard(NextResponse.next());
  res.cookies.set(sessionCookie(await issue(secret!, s.iat, now), Math.max(0, s.iat + ABSOLUTE_SECONDS - now)));
  return res;
}

export const config = { matcher: ["/dashboard", "/dashboard/:path*", "/api/auth/:path*"] };
