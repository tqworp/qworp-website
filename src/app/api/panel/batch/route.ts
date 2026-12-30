// PR-167 Part 3: "Apply" for a list of changes. The page posts the list's exact text; one fresh Google sign-in whose nonce
// signs exactly that text files ONE request. The VM checks every change together, sends one Telegram list and applies what
// passed on one yes. Signed out, a foreign origin, or a change the grid does not offer: the ordinary 404, nothing filed.
import { NextRequest, NextResponse } from "next/server";
import { dashConfig, SESSION_COOKIE } from "@/lib/dash/config";
import { authUrl, pkceChallenge, random } from "@/lib/dash/google";
import { allow } from "@/lib/dash/ratelimit";
import { verify } from "@/lib/dash/session";
import { GRID_KEY, isoSeconds, listText, nonceForBatch, parseChanges, readJson, sealPending, SWITCH_COOKIE, type Grid } from "@/lib/dash/panel";

const text = (body: string, status: number) =>
  new NextResponse(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

export async function POST(req: NextRequest) {
  const c = dashConfig();
  const now = Math.floor(Date.now() / 1000);
  if (!(await verify(c.sessionSecret, req.cookies.get(SESSION_COOKIE)?.value, now))) return text("Not Found", 404);
  if (req.headers.get("origin") !== c.baseUrl) return text("Not Found", 404);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  if (!allow(`panel:${ip}`)) return text("Too many requests. Try again in 15 minutes.", 429);
  const raw = String((await req.formData()).get("changes") || "");
  let grid: Grid | null = null;
  try {
    grid = await readJson<Grid>(c, GRID_KEY);
  } catch {
    return text("Not Found", 404);
  }
  const list = grid ? parseChanges(grid, raw) : null;
  if (!list) return text("Nothing was sent. A switch in the list is not offered any more, or the list is too long. Go back, reload the page and set the changes again.", 409);
  const p = { id: crypto.randomUUID(), account: "list", sleeve: "", on: true, batch: listText(list), issued_at: isoSeconds(Date.now()),
    state: random(), verifier: random(48) };
  const res = NextResponse.redirect(
    authUrl({ clientId: c.googleClientId, redirectUri: `${c.baseUrl}/api/auth/callback`, state: p.state,
      nonce: await nonceForBatch(p), challenge: await pkceChallenge(p.verifier) }),
    303,
  );
  // As /api/panel/switch: Lax (Google's redirect back is a cross-site top-level GET), sealed HS256, 10 minutes.
  res.cookies.set({ name: SWITCH_COOKIE, value: await sealPending(c.sessionSecret, p, now), httpOnly: true, secure: true,
    sameSite: "lax", path: "/", maxAge: 600 });
  res.headers.set("cache-control", "no-store");
  return res;
}
