// PR-136 Part B: the founder's consolidated view of every account. Read-only: no order, arming or sizing control.
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { dashConfig, SESSION_COOKIE, STALE_SECONDS } from "@/lib/dash/config";
import { verify } from "@/lib/dash/session";
import { readSnapshot, type Account, type Snapshot } from "@/lib/dash/snapshot";

export const metadata: Metadata = { title: "Accounts", robots: { index: false, follow: false } };

const usd = (x: number | null | undefined) =>
  x == null ? "—" : x.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const pct = (x: number | null | undefined) => (x == null ? "—" : `${(x * 100).toFixed(1)}%`);
const day = (iso?: string) => (iso ? iso.slice(0, 10) : "—");

function SignIn({ note }: { note?: string }) {
  return (
    <main className="mx-auto max-w-md px-4 py-24 text-center">
      <h1 className="text-2xl font-semibold">Accounts</h1>
      {note ? <p className="mt-4 text-sm opacity-70">{note}</p> : null}
      <a href="/api/auth/login" className="mt-8 inline-block rounded-md border px-5 py-2.5 text-sm font-medium">
        Sign in with Google
      </a>
    </main>
  );
}

function Row({ a, total }: { a: Account | Snapshot["total"]; total?: boolean }) {
  const acc = a as Account;
  return (
    <tr className={total ? "border-t-2 font-semibold" : "border-t"}>
      <td className="py-2 pr-4">
        <div>{total ? "All accounts" : acc.name || "—"}</div>
        <div className="text-xs opacity-60">{a.label}</div>
      </td>
      <td className="py-2 pr-4 text-right tabular-nums">{usd(a.equity)}</td>
      <td className="py-2 pr-4 text-right tabular-nums">
        {total || !acc.latest_flow ? "—" : (<><div>{usd(acc.latest_flow.amount)}</div><div className="text-xs opacity-60">{acc.latest_flow.type} {day(acc.latest_flow.at)}</div></>)}
      </td>
      <td className="py-2 pr-4 text-right tabular-nums">{usd(a.deposits + a.transfers_in)}</td>
      <td className="py-2 pr-4 text-right tabular-nums">{usd(a.withdrawals + a.transfers_out)}</td>
      <td className="py-2 pr-4 text-right tabular-nums">{usd(a.realised_pnl)}</td>
      <td className="py-2 pr-4 text-right tabular-nums">{pct(a.return_since_start)}</td>
      <td className="py-2 pr-4 text-right tabular-nums">
        {pct(a.cagr)} <span className="text-xs opacity-60">({a.days} d)</span>
      </td>
    </tr>
  );
}

type View = { kind: "signin" } | { kind: "error" } | { kind: "ok"; snap: Snapshot; age: number };

// Request-time work (clock, cookie, bucket read) kept outside the component body.
async function load(): Promise<View> {
  const c = dashConfig();
  const now = Math.floor(Date.now() / 1000);
  const s = await verify(c.sessionSecret, (await cookies()).get(SESSION_COOKIE)?.value, now);
  if (!s) return { kind: "signin" };
  try {
    const snap = await readSnapshot(c);
    return { kind: "ok", snap, age: now - Math.floor(Date.parse(snap.generated_at) / 1000) };
  } catch {
    return { kind: "error" };
  }
}

export default async function Dashboard() {
  const v = await load();
  if (v.kind === "signin") return <SignIn />;
  if (v.kind === "error") return <main className="mx-auto max-w-3xl px-4 py-24">The snapshot cannot be read right now.</main>;
  const { snap, age } = v;
  return (
    <main className="mx-auto max-w-6xl px-4 py-16">
      <div className="flex items-baseline justify-between gap-4">
        <h1 className="text-2xl font-semibold">Accounts</h1>
        <form action="/api/auth/logout" method="post"><button className="text-sm underline">Sign out</button></form>
      </div>
      <p className={`mt-2 text-sm ${age > STALE_SECONDS ? "font-semibold text-red-600" : "opacity-60"}`}>
        {age > STALE_SECONDS ? `STALE: last snapshot ${Math.round(age / 60)} min ago (${snap.generated_at} UTC) — numbers are not live.` : `As of ${snap.generated_at.slice(0, 16).replace("T", " ")} UTC`}
      </p>
      <div className="mt-6 overflow-x-auto">
        <table className="w-full min-w-[56rem] text-sm">
          <thead className="text-left text-xs uppercase opacity-60">
            <tr>
              <th className="pb-2 pr-4">Account</th><th className="pb-2 pr-4 text-right">Equity</th>
              <th className="pb-2 pr-4 text-right">Latest flow</th><th className="pb-2 pr-4 text-right">Money in</th>
              <th className="pb-2 pr-4 text-right">Money out</th><th className="pb-2 pr-4 text-right">Realised P&amp;L</th>
              <th className="pb-2 pr-4 text-right">Return</th><th className="pb-2 pr-4 text-right">CAGR</th>
            </tr>
          </thead>
          <tbody>
            {snap.accounts.map((a) => <Row key={a.label} a={a} />)}
            <Row a={snap.total} total />
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs opacity-60">
        Money in/out include transfers between sub-accounts. Realised P&amp;L is after fees, with deposits and withdrawals
        excluded. Return is time-weighted; CAGR is shown from 30 days, with the days it rests on beside it.
      </p>
      <h2 className="mt-12 text-lg font-semibold">Strategies</h2>
      <div className="mt-4 grid gap-6 md:grid-cols-2">
        {snap.accounts.map((a) => (
          <section key={a.label} className="rounded-md border p-4">
            <h3 className="font-medium">{a.label} <span className="text-xs opacity-60">margin {pct(a.margin_use)}</span></h3>
            <ul className="mt-2 space-y-1 text-sm">
              {a.strategies.map((st) => (
                <li key={st.name} className="flex justify-between gap-4">
                  <span>{st.name} <span className="text-xs opacity-60">{st.armed == null ? "" : st.armed ? "armed" : "not armed"}</span></span>
                  <span className="tabular-nums opacity-80">{st.positions.length ? st.positions.map((p) => `${p.symbol} ${p.size > 0 ? "+" : ""}${p.size}`).join(", ") : "flat"}</span>
                </li>
              ))}
            </ul>
            {Object.keys(a.income).length ? <p className="mt-2 text-xs opacity-60">Income (credits): {Object.entries(a.income).map(([k, v]) => `${k} ${v}`).join(", ")}</p> : null}
          </section>
        ))}
      </div>
    </main>
  );
}
