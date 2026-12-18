import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/dash/config";

export async function POST() {
  const r = new NextResponse(null, { status: 303, headers: { location: "/", "cache-control": "no-store" } });
  r.cookies.set({ name: SESSION_COOKIE, value: "", httpOnly: true, secure: true, sameSite: "strict", path: "/", maxAge: 0 });
  return r;
}
