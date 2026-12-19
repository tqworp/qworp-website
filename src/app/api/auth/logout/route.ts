import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/dash/config";
import { LASTREQ_COOKIE } from "@/lib/dash/panel";

export async function POST() {
  const r = new NextResponse(null, { status: 303, headers: { location: "/", "cache-control": "no-store" } });
  r.cookies.set({ name: SESSION_COOKIE, value: "", httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });
  r.cookies.set({ name: LASTREQ_COOKIE, value: "", httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });
  return r;
}
