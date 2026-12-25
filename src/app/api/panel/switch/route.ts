// PR-153 (r3) item 11: the founder asks for one switch (named sleeve, named account, on or off). The page posts here;
// this starts a fresh Google sign-in whose nonce signs exactly this switch, then the callback files the request.
// Signed out, a foreign origin, or a sleeve/account the grid does not offer: the site's ordinary 404, nothing filed.
import { NextRequest, NextResponse } from "next/server";
import { dashConfig, SESSION_COOKIE } from "@/lib/dash/config";
import { authUrl, pkceChallenge, random } from "@/lib/dash/google";
import { allow } from "@/lib/dash/ratelimit";
import { verify } from "@/lib/dash/session";
import { askable, GRID_KEY, isoSeconds, nonceFor, parseSize, parseWeekend, readJson, sealPending, sizeable, sizesFor, SWITCH_COOKIE, weekendable,
  type Grid } from "@/lib/dash/panel";

const notFound = () =>
  new NextResponse("Not Found", { status: 404, headers: { "content-type": "text/plain", "cache-control": "no-store" } });

export async function POST(req: NextRequest) {
  const c = dashConfig();
  const now = Math.floor(Date.now() / 1000);
  if (!(await verify(c.sessionSecret, req.cookies.get(SESSION_COOKIE)?.value, now))) return notFound();
  if (req.headers.get("origin") !== c.baseUrl) return notFound();
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  if (!allow(`panel:${ip}`)) return new NextResponse("Too many requests. Try again in 15 minutes.", { status: 429 });
  const f = await req.formData();
  const account = String(f.get("account") || ""), sleeve = String(f.get("sleeve") || ""), on = f.get("on") === "on";
  if (!["on", "off"].includes(String(f.get("on")))) return notFound();
  let grid: Grid | null = null;
  try {
    grid = await readJson<Grid>(c, GRID_KEY);
  } catch {
    return notFound();
  }
  if (!grid || !askable(grid, account, sleeve)) return notFound();
  // PR-160 go note 8 round 2: a size only with "on", only one of the sleeve's sizes (0.25/0.5/0.75/1; gold also 1.5
  // while the grid names it), only on a cell the grid shows sized
  const size = parseSize(f.get("size"), sizesFor(grid, sleeve));
  if (size === undefined || (size !== null && (!on || !sizeable(grid, account, sleeve)))) return notFound();
  // PR-160 go note 9 s1: a weekend only for a per-weekend gold cell, only its coming weekend or the one after
  const weekend = parseWeekend(f.get("weekend"));
  if (weekend === undefined || (weekend !== null && !weekendable(grid, account, sleeve, weekend))) return notFound();
  const p = { id: crypto.randomUUID(), account, sleeve, on, issued_at: isoSeconds(Date.now()), state: random(), verifier: random(48),
    ...(size !== null ? { size } : {}), ...(weekend !== null ? { weekend } : {}) };
  const res = NextResponse.redirect(
    authUrl({ clientId: c.googleClientId, redirectUri: `${c.baseUrl}/api/auth/callback`, state: p.state,
      nonce: await nonceFor(p), challenge: await pkceChallenge(p.verifier) }),
    303,
  );
  // Lax: Google's redirect back is a cross-site top-level GET; sealed (HS256), 10 minutes, no identity.
  res.cookies.set({ name: SWITCH_COOKIE, value: await sealPending(c.sessionSecret, p, now), httpOnly: true, secure: true,
    sameSite: "lax", path: "/", maxAge: 600 });
  res.headers.set("cache-control", "no-store");
  return res;
}
