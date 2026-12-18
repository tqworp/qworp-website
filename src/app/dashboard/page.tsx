// PR-136 Part B: the founder's consolidated view of every account. Read-only: no order, arming or sizing control.
// Signed out (or any account but the founder's): a plain 404 -- no data, no names, no sign that the page exists.
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { dashConfig, SESSION_COOKIE, STALE_SECONDS } from "@/lib/dash/config";
import { verify } from "@/lib/dash/session";
import {
  readSnapshot,
  type Account,
  type FillSleeves,
  type Sleeves,
  type Snapshot,
  type Total,
} from "@/lib/dash/snapshot";

export const dynamic = "force-dynamic";
// PR-156 item 2: CAGR only once an account has 180 days (an annualised figure on less is noise).
const CAGR_MIN_DAYS = 180;
const cagrNote = (n: string) => n.replace(/CAGR is shown from \d+ days/, `CAGR is shown from ${CAGR_MIN_DAYS} days`);

export const metadata: Metadata = { title: "Accounts", robots: { index: false, follow: false, nocache: true } };

const usd = (x: number | null | undefined) =>
  x == null ? "—" : x.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const pct = (x: number | null | undefined) => (x == null ? "—" : `${(x * 100).toFixed(1)}%`);
const day = (iso?: string | null) => (iso ? iso.slice(0, 10) : "—");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayMonth = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
// PR-156 item 1: the time-weighted return is shown beside A_long's return (the founder's account with INR cycling).
const TWR_ACCOUNTS = new Set(["A_long"]);
const credits = (inc: Record<string, number>) =>
  Object.entries(inc || {})
    .map(([k, v]) => `${k === "REF_USD" ? "referral" : k === "TFC_USD" ? "fee credits" : k} ${v}`)
    .join(", ");

type View = { kind: "none" } | { kind: "error" } | { kind: "ok"; snap: Snapshot; age: number };

// Request-time work (clock, cookie, bucket read) is kept outside the component body.
async function load(): Promise<View> {
  const c = dashConfig();
  const now = Math.floor(Date.now() / 1000);
  const s = await verify(c.sessionSecret, (await cookies()).get(SESSION_COOKIE)?.value, now);
  if (!s) return { kind: "none" };
  try {
    const snap = await readSnapshot(c);
    return { kind: "ok", snap, age: now - Math.floor(Date.parse(snap.generated_at) / 1000) };
  } catch {
    return { kind: "error" };
  }
}

function Row({ a, total, net }: { a: Account | Total; total?: boolean; net: boolean }) {
  const acc = a as Account;
  return (
    <tr className={total ? "border-t-2 font-semibold" : "border-t"}>
      <td className="py-2 pr-4">
        <div>{total ? "All accounts" : acc.name || a.label}</div>
        <div className="text-xs opacity-60">
          {total ? "" : `${a.label} · `}
          {a.history_from ? `from ${dayMonth(a.history_from)} ${a.history_from.slice(0, 4)}` : "start not known"}
        </div>
      </td>
      <td className="py-2 pr-4 text-right tabular-nums">{usd(a.equity)}</td>
      <td className="py-2 pr-4 text-right tabular-nums">
        {total || !acc.latest_flow ? "—" : (
          <>
            <div>{usd(acc.latest_flow.amount)}</div>
            <div className="text-xs opacity-60">{acc.latest_flow.type.replace(/_/g, " ")} {day(acc.latest_flow.at)}</div>
          </>
        )}
      </td>
      {!net ? (
        <>
          <td className="py-2 pr-4 text-right tabular-nums">
            <div>{usd(a.deposits)}</div>
            <div className="text-xs opacity-60">+ transfers in {usd(a.transfers_in)}</div>
          </td>
          <td className="py-2 pr-4 text-right tabular-nums">
            <div>{usd(a.withdrawals)}</div>
            <div className="text-xs opacity-60">+ transfers out {usd(a.transfers_out)}</div>
          </td>
        </>
      ) : (
        <td
          className="py-2 pr-4 text-right tabular-nums"
          title={`Deposits ${usd(a.deposits)}, withdrawals ${usd(a.withdrawals)}, transfers in ${usd(a.transfers_in)}, transfers out ${usd(a.transfers_out)}`}
        >
          <div>
            {usd(a.net_in ?? null)} <span className="text-xs opacity-60">({a.moves} {a.moves === 1 ? "move" : "moves"})</span>
          </div>
          <div className="text-xs opacity-60">
            gross in {usd(a.deposits + a.transfers_in)} · out {usd(a.withdrawals + a.transfers_out)}
          </div>
        </td>
      )}
      <td className="py-2 pr-4 text-right tabular-nums">
        <div>{usd(a.realised_pnl)}</div>
        {Object.keys(a.income || {}).length ? <div className="text-xs opacity-60">credits: {credits(a.income)}</div> : null}
      </td>
      <td className="py-2 pr-4 text-right tabular-nums">
        <div>{pct(a.return_since_start)}</div>
        {!total && TWR_ACCOUNTS.has(a.label) && acc.twr ? (
          <div className="text-xs opacity-60">
            time-weighted {pct(acc.twr.value)} from {dayMonth(acc.twr.from)}
          </div>
        ) : null}
      </td>
      <td className="py-2 pr-4 text-right tabular-nums">
        {a.days >= CAGR_MIN_DAYS ? pct(a.cagr) : "—"} <span className="text-xs opacity-60">({a.days} d)</span>
      </td>
    </tr>
  );
}

function ByFillSleeve({ s }: { s: FillSleeves }) {
  return (
    <div className="mt-4">
      <h4 className="text-xs uppercase opacity-60">
        By sleeve from {dayMonth(s.from)} {s.from.slice(0, 4)}: net, open positions at current mark
      </h4>
      <table className="mt-1 w-full text-sm">
        <thead className="text-left text-xs opacity-60">
          <tr>
            <th className="pr-2 font-normal">Sleeve</th>
            <th className="pr-2 text-right font-normal">Net</th>
            <th className="pr-2 text-right font-normal">Realised</th>
            <th className="pr-2 text-right font-normal">Fees</th>
            <th className="text-right font-normal">Fills</th>
          </tr>
        </thead>
        <tbody>
          {s.rows.map((r) => (
            <tr key={r.name} className="border-t">
              <td className="py-1 pr-2">{r.name}</td>
              <td className="py-1 pr-2 text-right tabular-nums">{usd(r.net)}</td>
              <td className="py-1 pr-2 text-right tabular-nums">{usd(r.net - r.open_value)}</td>
              <td className="py-1 pr-2 text-right tabular-nums">{usd(r.fees)}</td>
              <td className="py-1 text-right tabular-nums">{r.fills || ""}</td>
            </tr>
          ))}
          <tr className="border-t-2 font-semibold">
            <td className="py-1 pr-2">Total</td>
            <td className="py-1 pr-2 text-right tabular-nums">{usd(s.total)}</td>
            <td className="py-1 pr-2 text-right tabular-nums">
              {usd(s.rows.reduce((t, r) => t + r.net - r.open_value, 0))}
            </td>
            <td />
            <td />
          </tr>
        </tbody>
      </table>
      <p className="mt-1 text-xs opacity-60">
        Net = realised (after its own fees and funding) + open positions valued at the current mark. Wallet over the
        same dates {usd(s.wallet_total)}.
      </p>
    </div>
  );
}

function BySleeve({ s }: { s: Sleeves }) {
  return (
    <div className="mt-4">
      <h4 className="text-xs uppercase opacity-60">By sleeve, realised</h4>
      <table className="mt-1 w-full text-sm">
        <thead className="text-left text-xs opacity-60">
          <tr>
            <th className="pr-2 font-normal">Sleeve</th>
            <th className="pr-2 text-right font-normal">P&amp;L</th>
            <th className="pr-2 text-right font-normal">Trades</th>
            <th className="text-right font-normal">Won</th>
          </tr>
        </thead>
        <tbody>
          {s.rows.map((r) => (
            <tr key={r.name} className="border-t">
              <td className="py-1 pr-2">{r.name}</td>
              <td className="py-1 pr-2 text-right tabular-nums">{usd(r.realised)}</td>
              <td className="py-1 pr-2 text-right tabular-nums">{r.trades ?? ""}</td>
              <td className="py-1 text-right tabular-nums">{r.won_pct == null ? "" : `${r.won_pct.toFixed(0)}%`}</td>
            </tr>
          ))}
          <tr className="border-t-2 font-semibold">
            <td className="py-1 pr-2">Total</td>
            <td className="py-1 pr-2 text-right tabular-nums">{usd(s.total)}</td>
            <td />
            <td />
          </tr>
        </tbody>
      </table>
      {s.open.map((o) => (
        <p key={o.name} className="mt-1 text-xs opacity-60">
          {`Open, not in the total: ${o.name}, premium ${usd(o.premium)}` +
            (o.pnl_now == null ? "" : `, P&L now ${usd(o.pnl_now)}`) +
            (o.at ? ` (${o.at.slice(0, 16).replace("T", " ")} UTC)` : "")}
        </p>
      ))}
    </div>
  );
}

export default async function Dashboard() {
  const v = await load();
  if (v.kind === "none") notFound();
  if (v.kind === "error") return <main className="mx-auto max-w-3xl px-4 py-24">The snapshot cannot be read right now.</main>;
  const { snap, age } = v;
  // PR-156 item 1: net money in with the count of moves, once the snapshot carries it for every row
  const net = [...snap.accounts, snap.total].every((a) => a.net_in != null && a.moves != null);
  const stale = age > STALE_SECONDS;
  return (
    <main className="mx-auto max-w-6xl px-4 py-16">
      <div className="flex items-baseline justify-between gap-4">
        <h1 className="text-2xl font-semibold">Accounts</h1>
        <form action="/api/auth/logout" method="post">
          <button className="text-sm underline">Sign out</button>
        </form>
      </div>
      <p className={`mt-2 text-sm ${stale ? "font-semibold text-red-600" : "opacity-60"}`}>
        {stale
          ? `STALE: the last snapshot is ${Math.round(age / 60)} min old (${snap.generated_at.slice(0, 16).replace("T", " ")} UTC). These numbers are not live.`
          : `As of ${snap.generated_at.slice(0, 16).replace("T", " ")} UTC`}
      </p>
      <div className="mt-6 overflow-x-auto">
        <table className="w-full min-w-[60rem] text-sm">
          <thead className="text-left text-xs uppercase opacity-60">
            <tr>
              <th className="pb-2 pr-4">Account</th>
              <th className="pb-2 pr-4 text-right">Equity</th>
              <th className="pb-2 pr-4 text-right">Latest flow</th>
              {net ? (
                <th className="pb-2 pr-4 text-right">Net money in</th>
              ) : (
                <>
                  <th className="pb-2 pr-4 text-right">Deposits</th>
                  <th className="pb-2 pr-4 text-right">Withdrawals</th>
                </>
              )}
              <th className="pb-2 pr-4 text-right">Realised P&amp;L</th>
              <th className="pb-2 pr-4 text-right">Return</th>
              <th className="pb-2 pr-4 text-right">CAGR</th>
            </tr>
          </thead>
          <tbody>
            {snap.accounts.map((a) => (
              <Row key={a.label} a={a} net={net} />
            ))}
            <Row a={snap.total} total net={net} />
          </tbody>
        </table>
      </div>
      <ul className="mt-3 space-y-1 text-xs opacity-60">
        {snap.notes.map((n) => cagrNote(n)).map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
      <h2 className="mt-12 text-lg font-semibold">Strategies</h2>
      <div className="mt-4 grid gap-6 md:grid-cols-3">
        {snap.accounts.map((a) => (
          <section key={a.label} className="rounded-md border p-4">
            <h3 className="font-medium">
              {a.label} <span className="text-xs opacity-60">margin in use {pct(a.margin_use)}</span>
            </h3>
            {a.history_note ? <p className="mt-1 text-xs opacity-60">{a.history_note}</p> : null}
            <ul className="mt-2 space-y-1 text-sm">
              {a.strategies.map((st) => (
                <li key={st.name} className="flex justify-between gap-4">
                  <span>
                    {st.name}{" "}
                    <span className="text-xs opacity-60">
                      {st.armed == null ? "" : st.armed ? "armed" : "not armed"}
                      {st.note ? ` — ${st.note}` : ""}
                    </span>
                  </span>
                  <span className="text-right tabular-nums opacity-80">
                    {st.positions.length ? st.positions.map((p) => `${p.symbol} ${p.size > 0 ? "+" : ""}${p.size}`).join(", ") : "flat"}
                  </span>
                </li>
              ))}
            </ul>
            {!a.sleeves ? null : "from" in a.sleeves ? (
              <ByFillSleeve s={a.sleeves} />
            ) : (
              <BySleeve s={a.sleeves} />
            )}
          </section>
        ))}
      </div>
    </main>
  );
}
