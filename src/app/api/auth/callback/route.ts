import { NextRequest, NextResponse } from "next/server";
import { ABSOLUTE_SECONDS, dashConfig, LOGIN_COOKIE, panelWriteConfig } from "@/lib/dash/config";
import { allowed, exchange } from "@/lib/dash/google";
import { issue, sessionCookie } from "@/lib/dash/session";
import { LASTREQ_COOKIE, nonceOf, openPending, putRequest, SWITCH_COOKIE } from "@/lib/dash/panel";

const page = (body: string, status = 200) =>
  new NextResponse(`<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex">${body}`, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });

const OWN = /^(token exchange HTTP \d{3}|no id_token|panel request HTTP \d{3}|bad id|bad issued_at|dashboard not configured: [A-Z0-9_]+ missing)$/;
/** The error's name, and its message only when it is one of this code's own fixed texts (no other text is logged). */
const reason = (e: unknown) => {
  const x = e as Error;
  return OWN.test(String(x?.message)) ? `${x.name}: ${x.message}` : String(x?.name);
};

export async function GET(req: NextRequest) {
  const c = dashConfig();
  const q = req.nextUrl.searchParams;
  const now0 = Math.floor(Date.now() / 1000);
  const pending = await openPending(c.sessionSecret, req.cookies.get(SWITCH_COOKIE)?.value, now0);
  if (pending && q.get("state") === pending.state) return switchCallback(req, pending);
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
    return fail(`verification error ${reason(e)}`);
  }
  if (!ok) return fail("not the allowed account");
  const now = Math.floor(Date.now() / 1000);
  // PR-158 go note 1: the 24-hour viewing session (SameSite=Lax), issued only after the allowed-email check above.
  const r = page('<meta http-equiv="refresh" content="0;url=/dashboard"><p><a href="/dashboard">Continue</a></p>');
  r.cookies.set(sessionCookie(await issue(c.sessionSecret, now, now), ABSOLUTE_SECONDS));
  r.cookies.delete(LOGIN_COOKIE);
  return r;
}

// PR-153 (r3): the sign-in that signs one switch. The session was checked when the switch was asked (the Strict session
// cookie is not sent on Google's cross-site redirect); the sealed 10-minute switch cookie carries that. Files the request
// for the VM and shows the panel. The token is checked here (nonce = this switch) and again on the VM, which alone acts on it.
async function switchCallback(req: NextRequest, p: NonNullable<Awaited<ReturnType<typeof openPending>>>) {
  const c = dashConfig();
  const fail = (why: string) => {
    console.warn(`[panel] switch refused: ${why}`);
    const r = new NextResponse("Not Found", { status: 404, headers: { "content-type": "text/plain", "cache-control": "no-store" } });
    r.cookies.delete(SWITCH_COOKIE);
    return r;
  };
  const code = req.nextUrl.searchParams.get("code");
  if (!code) return fail("no code");
  try {
    const idt = await exchange({ code, verifier: p.verifier, clientId: c.googleClientId, clientSecret: c.googleClientSecret,
      redirectUri: `${c.baseUrl}/api/auth/callback` });
    const nonce = await nonceOf(p); // one switch, or the "all" list (PR-160 go note 8)
    if (!(await allowed(idt, { clientId: c.googleClientId, nonce, allowedEmail: c.allowedEmail }))) return fail("not the allowed account");
    await putRequest({ ...c, ...panelWriteConfig() }, p.items
      ? { id: p.id, items: p.items, on: p.on, issued_at: p.issued_at, id_token: idt }
      : { id: p.id, account: p.account, sleeve: p.sleeve, on: p.on, issued_at: p.issued_at, id_token: idt,
          ...(p.size != null ? { size: p.size } : {}), // round 2: the size the nonce signed
          ...(p.weekend != null ? { weekend: p.weekend } : {}) }); // go note 9 s1: the weekend the nonce signed
  } catch (e) {
    // PR-159 go note 4: the reason, not only the type. Every message here is this code's own text with an HTTP status
    // ("token exchange HTTP 400", "panel request HTTP 403", "no id_token", ...) -- never a key, token or address.
    return fail(`error ${reason(e)}`);
  }
  const r = page('<meta http-equiv="refresh" content="0;url=/dashboard#controls"><p><a href="/dashboard#controls">Continue</a></p>');
  r.cookies.set({ name: LASTREQ_COOKIE, value: p.id, httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 86400 });
  r.cookies.delete(SWITCH_COOKIE);
  return r;
}
