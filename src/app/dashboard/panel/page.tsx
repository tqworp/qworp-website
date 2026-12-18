// PR-153 (r3) Part 2: every account by every sleeve with its true state, as the VM last published it. A switchable
// sleeve (one with a template) offers on/off; the rest read "not yet switchable". A switch only names a sleeve, an
// account and on/off: size, floors and templates stay code changes. Signed out: the site's ordinary 404.
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { dashConfig, SESSION_COOKIE } from "@/lib/dash/config";
import { verify } from "@/lib/dash/session";
import { GRID_KEY, LASTREQ_COOKIE, readJson, RESULT_PREFIX, UUID4, type Cell, type Grid, type Result } from "@/lib/dash/panel";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Panel", robots: { index: false, follow: false, nocache: true } };

type View = { kind: "none" } | { kind: "error" } | { kind: "ok"; grid: Grid | null; last: Result | null; lastId: string | null; age: number | null };

async function load(): Promise<View> {
  const c = dashConfig();
  const now = Math.floor(Date.now() / 1000);
  const jar = await cookies();
  if (!(await verify(c.sessionSecret, jar.get(SESSION_COOKIE)?.value, now))) return { kind: "none" };
  const lastId = jar.get(LASTREQ_COOKIE)?.value || null;
  try {
    const grid = await readJson<Grid>(c, GRID_KEY);
    const last = lastId && UUID4.test(lastId) ? await readJson<Result>(c, `${RESULT_PREFIX}${lastId}.json`) : null;
    return { kind: "ok", grid, last, lastId, age: grid ? now - Math.floor(Date.parse(grid.at) / 1000) : null };
  } catch {
    return { kind: "error" };
  }
}

const fmtLast = (x: unknown) => {
  if (x == null) return "—";
  if (typeof x === "string") return x;
  const o = x as Record<string, unknown>;
  return [o.at, o.what ?? o.symbol ?? o.id, o.result ?? o.pnl].filter((v) => v != null && v !== "").map(String).join(" · ") || JSON.stringify(x).slice(0, 120);
};

function CellView({ account, sleeve, c, founder }: { account: string; sleeve: string; c: Cell; founder: boolean }) {
  const on = ["on", "armed", "live"].includes(c.state);
  return (
    <td className="border-t py-2 pr-4 align-top text-sm">
      <div className="font-medium">{c.state}</div>
      {c.size_rule ? <div className="text-xs opacity-70">{c.size_rule}</div> : null}
      <div className="text-xs opacity-70">last: {fmtLast(c.last)}</div>
      {c.open && c.open.length ? (
        <div className="text-xs opacity-70">open: {c.open.map((p) => `${p.symbol} ${p.size > 0 ? "+" : ""}${p.size}`).join(", ")}</div>
      ) : null}
      {c.note ? <div className="text-xs opacity-60">{c.note}</div> : null}
      {c.switchable ? (
        <form method="post" action="/api/panel/switch" className="mt-1">
          <input type="hidden" name="account" value={account} />
          <input type="hidden" name="sleeve" value={sleeve} />
          <input type="hidden" name="on" value={on ? "off" : "on"} />
          <button type="submit" className="rounded border px-2 py-0.5 text-xs">
            Turn {on ? "off" : "on"} for {account}
          </button>
        </form>
      ) : (
        <div className="mt-1 text-xs opacity-50">{founder && sleeve === "hand_copy" ? "source account" : "not yet switchable"}</div>
      )}
    </td>
  );
}

export default async function PanelPage() {
  const v = await load();
  if (v.kind === "none") notFound();
  if (v.kind === "error") return <main className="mx-auto max-w-6xl p-8">The panel could not be read just now. Try again shortly.</main>;
  const g = v.grid;
  const waiting = v.last && /waiting|approved/.test(v.last.status);
  return (
    <main className="mx-auto max-w-[110rem] p-8">
      {waiting ? <meta httpEquiv="refresh" content="15" /> : null}
      <h1 className="mb-1 text-2xl font-semibold">Control panel</h1>
      <p className="mb-4 text-sm opacity-70">
        {g ? `Published by the VM ${g.at}${v.age != null && v.age > 300 ? ` (${Math.round(v.age / 60)} min ago: stale)` : ""}.` : "Not published yet."}{" "}
        A switch asks for a fresh Google sign-in, then your Telegram yes naming the code, account and sleeve. Pre-flight runs before anything goes live.
      </p>
      {v.last ? (
        <div className="mb-6 rounded border p-3 text-sm">
          <div className="font-medium">
            Last request: {v.last.account} {v.last.sleeve} {v.last.on ? "on" : "off"} — {v.last.status}
            {v.last.code ? ` (Telegram: yes ${v.last.code} ${v.last.account} ${v.last.sleeve} ${v.last.on ? "on" : "off"})` : ""}
          </div>
          {v.last.why ? <div>{v.last.why}</div> : null}
          {v.last.done ? <div className="text-xs opacity-70">{v.last.done.join("; ")}</div> : null}
          {v.last.live_at ? <div className="text-xs opacity-70">live: {v.last.live_at}</div> : null}
          {v.last.preflight ? (
            <ul className="mt-1 text-xs">
              {v.last.preflight.map((p) => <li key={p.check}>{p.level === "ok" ? "✓" : p.level === "warn" ? "!" : "✗"} {p.check}: {p.why}</li>)}
            </ul>
          ) : null}
        </div>
      ) : v.lastId ? <div className="mb-6 text-sm">Last request filed; the VM has not answered yet (it checks every 10 s).</div> : null}
      {g ? (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="text-left text-xs uppercase opacity-60">
                <th className="py-2 pr-4">Sleeve</th>
                {g.accounts.map((a) => (
                  <th key={a.label} className="py-2 pr-4">{a.label}{a.status !== "open" ? ` (${a.status})` : ""}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {g.sleeves.map((s) => (
                <tr key={s.key}>
                  <td className="border-t py-2 pr-4 align-top text-sm font-medium">{s.title}</td>
                  {g.accounts.map((a) => {
                    const c = g.cells[a.label]?.[s.key];
                    return c ? <CellView key={a.label} account={a.label} sleeve={s.key} c={c} founder={a.founder} />
                      : <td key={a.label} className="border-t py-2 pr-4 text-sm opacity-50">—</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </main>
  );
}
