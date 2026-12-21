// PR-160 go note 8: "all on / all off" for one account (scope = its label) or every open account (scope = "*"). The
// page posts here; the switches are taken from the current grid (every askable cell not already in the state asked),
// and one fresh Google sign-in whose nonce signs exactly that list and direction files ONE request. The VM checks it,
// pre-flights the switches together, asks ONE Telegram yes ("yes CODE all N on|off"), applies them in order and stops
// at the first failure. Only while the VM's grid advertises "all"; otherwise, signed out or a foreign origin: the
// site's ordinary 404, nothing filed.
import { NextRequest, NextResponse } from "next/server";
import { dashConfig, SESSION_COOKIE } from "@/lib/dash/config";
import { authUrl, pkceChallenge, random } from "@/lib/dash/google";
import { allow } from "@/lib/dash/ratelimit";
import { verify } from "@/lib/dash/session";
import {
  allItems, GRID_KEY, isoSeconds, MAX_ITEMS, nonceForAll, readJson, sealPending, SWITCH_COOKIE, type Grid,
} from "@/lib/dash/panel";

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
  const scope = String(f.get("scope") || "");
  if (!["on", "off"].includes(String(f.get("on")))) return notFound();
  const on = f.get("on") === "on";
  let grid: Grid | null = null;
  try {
    grid = await readJson<Grid>(c, GRID_KEY);
  } catch {
    return notFound();
  }
  if (!grid || !grid.features?.includes("all")) return notFound();
  if (scope !== "*" && !grid.accounts.some((a) => a.label === scope && a.status === "open")) return notFound();
  const items = allItems(grid, scope, on);
  if (items.length === 0 || items.length > MAX_ITEMS) {
    const back = NextResponse.redirect(`${c.baseUrl}/dashboard#controls`, 303); // nothing to switch: nothing filed
    back.headers.set("cache-control", "no-store");
    return back;
  }
  const p = { id: crypto.randomUUID(), account: "all", sleeve: "", items, on, issued_at: isoSeconds(Date.now()),
    state: random(), verifier: random(48) };
  const res = NextResponse.redirect(
    authUrl({ clientId: c.googleClientId, redirectUri: `${c.baseUrl}/api/auth/callback`, state: p.state,
      nonce: await nonceForAll(p), challenge: await pkceChallenge(p.verifier) }),
    303,
  );
  // As /api/panel/switch: Lax (Google's redirect back is a cross-site top-level GET), sealed HS256, 10 minutes.
  res.cookies.set({ name: SWITCH_COOKIE, value: await sealPending(c.sessionSecret, p, now), httpOnly: true, secure: true,
    sameSite: "lax", path: "/", maxAge: 600 });
  res.headers.set("cache-control", "no-store");
  return res;
}
