// PR-158 item 5: Cancel the waiting switch request. Signed in, from this site, and only the request this browser filed
// (its id is in the __Host-qd_lastreq cookie, and the form must name the same id). Writes a cancel object for the VM
// with the write-only key; the VM drops the request only if it has not run. Anything else: the ordinary 404.
import { NextRequest, NextResponse } from "next/server";
import { dashConfig, panelWriteConfig, SESSION_COOKIE } from "@/lib/dash/config";
import { allow } from "@/lib/dash/ratelimit";
import { verify } from "@/lib/dash/session";
import { isoSeconds, LASTREQ_COOKIE, putCancel, UUID4 } from "@/lib/dash/panel";

const notFound = () =>
  new NextResponse("Not Found", { status: 404, headers: { "content-type": "text/plain", "cache-control": "no-store" } });

export async function POST(req: NextRequest) {
  const c = dashConfig();
  const now = Math.floor(Date.now() / 1000);
  if (!(await verify(c.sessionSecret, req.cookies.get(SESSION_COOKIE)?.value, now))) return notFound();
  if (req.headers.get("origin") !== c.baseUrl) return notFound();
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  if (!allow(`cancel:${ip}`)) return new NextResponse("Too many requests. Try again in 15 minutes.", { status: 429 });
  const target = String((await req.formData()).get("id") || "");
  const mine = req.cookies.get(LASTREQ_COOKIE)?.value || "";
  if (!UUID4.test(target) || target !== mine) return notFound();
  try {
    await putCancel({ ...c, ...panelWriteConfig() }, target, isoSeconds(Date.now()));
  } catch (e) {
    console.warn(`[panel] cancel not filed: ${(e as Error).name}`);
    return new NextResponse("The cancel could not be filed. Reply nothing on Telegram and the request expires by itself.",
      { status: 502, headers: { "content-type": "text/plain", "cache-control": "no-store" } });
  }
  const r = NextResponse.redirect(`${c.baseUrl}/dashboard#controls`, 303);
  r.headers.set("cache-control", "no-store");
  return r;
}
