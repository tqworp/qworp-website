// PR-167 item 3: the founder names the accounts. Signed in and from this site only; the VM checks the names again, keeps them
// and tells the change on Telegram. A name is words beside the account's code: it can change no switch, size or setting.
import { NextRequest, NextResponse } from "next/server";
import { dashConfig, panelWriteConfig, SESSION_COOKIE } from "@/lib/dash/config";
import { allow } from "@/lib/dash/ratelimit";
import { verify } from "@/lib/dash/session";
import { GRID_KEY, isoSeconds, NAME_PATTERN, putNames, readJson, type Grid } from "@/lib/dash/panel";

const text = (body: string, status: number) =>
  new NextResponse(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
const OK = new RegExp(`^(?:${NAME_PATTERN})$`, "u");

export async function POST(req: NextRequest) {
  const c = dashConfig();
  const now = Math.floor(Date.now() / 1000);
  if (!(await verify(c.sessionSecret, req.cookies.get(SESSION_COOKIE)?.value, now))) return text("Not Found", 404);
  if (req.headers.get("origin") !== c.baseUrl) return text("Not Found", 404);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  if (!allow(`names:${ip}`)) return text("Too many requests. Try again in 15 minutes.", 429);
  const f = await req.formData();
  let grid: Grid | null = null;
  try {
    grid = await readJson<Grid>(c, GRID_KEY);
  } catch {
    return text("Not Found", 404);
  }
  if (!grid?.features?.includes("names")) return text("Not Found", 404);
  const names: Record<string, string> = {};
  for (const a of grid.accounts) {
    const v = f.get(`name_${a.label}`);
    if (typeof v !== "string") continue;
    const n = v.replace(/\s+/g, " ").trim();
    if (n && !OK.test(n)) return text(`${a.label}: a name is 1-24 letters, digits, spaces or . ' & ( ) -. Go back and change it. Nothing was saved.`, 422);
    if (n !== (grid.names?.[a.label] ?? "")) names[a.label] = n;
  }
  if (Object.keys(names).length) {
    try {
      await putNames({ ...c, ...panelWriteConfig() }, names, isoSeconds(Date.now()));
    } catch (e) {
      console.warn(`[panel] names not filed: ${(e as Error).name}`); // never a name
      return text("The names could not be sent. Go back and try again.", 502);
    }
  }
  const r = NextResponse.redirect(`${c.baseUrl}/dashboard${Object.keys(names).length ? "?names=sent" : ""}#controls`, 303);
  r.headers.set("cache-control", "no-store");
  return r;
}
