// PR-158 item 4: the panel is now part of the one dashboard page. Signed in: sent to its controls; signed out: the
// site's ordinary 404, as before.
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { dashConfig, SESSION_COOKIE } from "@/lib/dash/config";
import { verify } from "@/lib/dash/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Vyuh", robots: { index: false, follow: false, nocache: true } };

export default async function PanelPage() {
  const c = dashConfig();
  const ok = await verify(c.sessionSecret, (await cookies()).get(SESSION_COOKIE)?.value, Math.floor(Date.now() / 1000));
  if (!ok) notFound();
  redirect("/dashboard#controls");
}
