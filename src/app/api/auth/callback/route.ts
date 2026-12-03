import { NextRequest, NextResponse } from "next/server";
import { ABSOLUTE_SECONDS, dashConfig, LOGIN_COOKIE } from "@/lib/dash/config";
import { allowed, exchange } from "@/lib/dash/google";
import { issue, sessionCookie } from "@/lib/dash/session";

const page = (body: string, status = 200) =>
  new NextResponse(`<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex">${body}`, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });

export async function GET(req: NextRequest) {
  const c = dashConfig();
  const q = req.nextUrl.searchParams;
  const [state, nonce, verifier] = (req.cookies.get(LOGIN_COOKIE)?.value || "").split(".");
  const fail = (why: string) => {
    console.warn(`[dashboard] sign-in refused: ${why}`); // never the address typed
    const r = new NextResponse("Not Found", { status: 404, headers: { "content-type": "text/plain", "cache-control": "no-store" } });
    r.cookies.delete(LOGIN_COOKIE);
    return r;
  };
  if (!state || q.get("state") !== state || !q.get("code")) return fail("state");
  let ok = false;
  try {
    const idt = await exchange({ code: q.get("code")!, verifier, clientId: c.googleClientId, clientSecret: c.googleClientSecret, redirectUri: `${c.baseUrl}/api/auth/callback` });
    ok = await allowed(idt, { clientId: c.googleClientId, nonce, allowedEmail: c.allowedEmail });
  } catch (e) {
    return fail(`verification error ${(e as Error).name}`);
  }
  if (!ok) return fail("not the allowed account");
  const now = Math.floor(Date.now() / 1000);
  // A same-site hop: a SameSite=Strict cookie set here is sent on the next, same-site navigation.
  const r = page('<meta http-equiv="refresh" content="0;url=/dashboard"><p><a href="/dashboard">Continue</a></p>');
  r.cookies.set(sessionCookie(await issue(c.sessionSecret, now, now), ABSOLUTE_SECONDS));
  r.cookies.delete(LOGIN_COOKIE);
  return r;
}
