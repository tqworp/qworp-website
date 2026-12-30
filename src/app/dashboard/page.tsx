// PR-158 item 4: the founder's one page (design "Vyuh dashboard redesign"), replacing /dashboard and /dashboard/panel:
// stat tiles, the waiting request with its expiry and Cancel, the sleeve grid (a toggle in every account x sleeve cell),
// then one card per account. Account labels only. Accounts and sleeves come from the VM's grid and snapshot, so a new key
// is a new column and a new card with no code change. A toggle only asks: the VM checks a fresh Google sign-in, the
// one-time nonce and the founder's Telegram yes before anything changes. Signed out: the site's ordinary 404.
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { dashConfig, SESSION_COOKIE, STALE_SECONDS } from "@/lib/dash/config";
import { verify } from "@/lib/dash/session";
import { both, GRID_KEY, LASTREQ_COOKIE, nameOf, readJson, RESULT_PREFIX, UUID4, type Grid, type ListItem, type Result } from "@/lib/dash/panel";
import { readSnapshot, type Snapshot } from "@/lib/dash/snapshot";
import {
  cards, dayMonth, signedPct, signedUsd, stamp, tiles, tone, usd, waitingOf, type Waiting,
} from "@/lib/dash/view";
import { Controls } from "./controls";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Vyuh", robots: { index: false, follow: false, nocache: true } };

const GRID_STALE_SECONDS = 5 * 60;

type View =
  | { kind: "none" }
  | { kind: "ok"; snap: Snapshot | null; grid: Grid | null; last: Result | null; lastId: string | null; now: number };

// Request-time work (clock, cookies, bucket reads) is kept outside the component body.
async function load(): Promise<View> {
  const c = dashConfig();
  const now = Math.floor(Date.now() / 1000);
  const jar = await cookies();
  if (!(await verify(c.sessionSecret, jar.get(SESSION_COOKIE)?.value, now))) return { kind: "none" };
  const raw = jar.get(LASTREQ_COOKIE)?.value || null;
  const lastId = raw && UUID4.test(raw) ? raw : null;
  const [snap, grid, last] = await Promise.all([
    readSnapshot(c).catch(() => null),
    readJson<Grid>(c, GRID_KEY).catch(() => null),
    lastId ? readJson<Result>(c, `${RESULT_PREFIX}${lastId}.json`).catch(() => null) : Promise.resolve(null),
  ]);
  return { kind: "ok", snap, grid, last, lastId, now };
}

const age = (iso: string | undefined, now: number) => (iso ? now - Math.floor(Date.parse(iso) / 1000) : null);
const sleeveTitle = (g: Grid, key?: string) => g.sleeves.find((s) => s.key === key)?.title ?? key ?? "";

// PR-167: a list of changes as the VM judged it (before the yes) or left it (after): where each goes from and to.
function ListLines({ items, grid }: { items: ListItem[]; grid: Grid | null }) {
  const mark = (i: ListItem) => i.result
    ? { done: ["pos", "Done"], failed: ["neg", "Failed"], check: ["neg", "Check"], "not run": ["neg", "Not run"], running: ["neg", "Not confirmed"] }[i.result] ?? ["m", i.result]
    : i.status === "refused" ? ["neg", "Refused"] : i.status === "same" ? ["m", "Already so"] : i.status === "pass" ? ["w", "Ready"] : ["m", ""];
  return (
    <ul className="qd-list">
      {items.map((i) => {
        const [cls, word] = mark(i);
        return (
          <li key={`${i.account}:${i.sleeve}:${i.weekend ?? ""}`}>
            <span className={cls}>{word}</span> <b>{both(grid, i.account)}</b> · {grid ? sleeveTitle(grid, i.sleeve) : i.sleeve}
            {i.weekend ? `, Fri ${dayMonth(i.weekend)}` : ""}{i.was ? <>: {i.was} → {i.to}</> : null}
            {i.worst != null && !i.result ? <span className="m"> · worst case after it {usd(i.worst, false)}{i.equity ? ` (${Math.round((i.worst / i.equity) * 100)}% of equity)` : ""}</span> : null}
            {i.error || (i.status !== "pass" && i.why) ? <span className="m"> · {i.error || i.why}</span> : null}
            {i.fits ? <span className="m"> · largest size that passes: {i.fits}x</span> : null}
          </li>
        );
      })}
    </ul>
  );
}

function Banner({ w, grid, now }: { w: Waiting; grid: Grid | null; now: number }) {
  const isAll = w.account === "all"; // PR-160 go note 8: one request naming several switches
  const z = w.size != null ? ` ${w.size}x` : ""; // round 2: the size the yes must name
  const wk = !isAll && w.weekend ? ` ${w.weekend}` : ""; // go note 9 s1: the gold weekend the yes must name
  const what = w.batch ? `Your list of changes${w.kind === "yes" ? `: ${w.n} ready` : ""}` : (isAll ? `All · ${w.sleeve} → ${w.on ? "On" : "Off"}`
    : w.account ? `${both(grid, w.account)} · ${grid ? sleeveTitle(grid, w.sleeve) : w.sleeve} → ${w.on ? "On" : "Off"}` : "Request filed")
    + (wk ? `, weekend of Fri ${dayMonth(w.weekend!)}` : "") + (z ? ` at${z}` : "");
  let text: string;
  if (w.kind === "yes") {
    const left = Math.max(0, Math.ceil((Date.parse(w.expiresAt!) / 1000 - now) / 60));
    const yes = w.batch ? `yes ${w.code} batch ${w.n}` : (isAll ? `yes ${w.code} all ${w.n} ${w.on ? "on" : "off"}` : `yes ${w.code} ${w.account} ${w.sleeve} ${w.on ? "on" : "off"}${wk}`) + z;
    text = `Reply on Telegram to the panel bot: ${yes}.${w.batch ? " Reply no to drop the list." : ""} ` +
      `This request expires at ${w.expiresAt!.slice(11, 16)} UTC (in ${left} ${left === 1 ? "minute" : "minutes"}).`;
  } else if (w.kind === "held") {
    text = `It arrived inside a window no change is applied in (${w.why?.replace(/^held until the window /, "").replace(/ ends$/, "")}). It is checked and sent to you when that ends.`;
  } else if (w.kind === "guard") {
    text = `Approved. It runs when the guard window ends (${w.why?.replace(/^approved; /, "")}).`;
  } else {
    text = "The VM picks it up within 10 seconds, checks it, then asks you on Telegram.";
  }
  const canCancel = !!grid?.features?.includes("cancel") && w.kind !== "filed";
  return (
    <div className="qd-banner">
      <div className="qd-banner-text">
        <div className="qd-banner-what">{what}</div>
        <div className="qd-banner-sub">{text}</div>
        {w.batch && w.items?.some((i) => i.status) ? <ListLines items={w.items} grid={grid} /> : null}
      </div>
      {canCancel ? (
        <form method="post" action="/api/panel/cancel">
          <input type="hidden" name="id" value={w.id} />
          <button type="submit" className="qd-cancel">Cancel request</button>
        </form>
      ) : null}
    </div>
  );
}

function LastDone({ last, grid }: { last: Result; grid: Grid | null }) {
  if (last.batch)
    return (
      <div className="qd-last m">
        Last list of changes: {last.status === "stopped" ? "not all of it was done" : last.status}{last.why && !last.items?.length ? ` (${last.why})` : ""} · {stamp(last.at)}
        {last.items?.length ? <ListLines items={last.items} grid={grid} /> : null}
      </div>
    );
  return (
    <p className="qd-last m">
      {/* PR-160 go note 2 Part A: a request refused before it is read (e.g. at the token check) carries no account or
          sleeve; say so instead of showing "undefined undefined off". */}
      Last request: {last.account && last.sleeve ? `${both(grid, last.account)} ${last.sleeve} ${last.on ? "on" : "off"}` : "your switch"},{" "}
      {last.status}
      {last.why ? ` (${last.why})` : ""} · {stamp(last.at)}
    </p>
  );
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const v = await load();
  const sent = (await searchParams).names === "sent";
  if (v.kind === "none") notFound();
  const { snap, grid, last, lastId, now } = v;
  const w = waitingOf(lastId, last);
  const t = tiles(snap, grid, w);
  const snapAge = age(snap?.generated_at, now), gridAge = age(grid?.at, now);
  const updated = snap?.generated_at ?? grid?.at;
  return (
    <div className="qd-page">
      {w ? <meta httpEquiv="refresh" content="15" /> : null}
      <div className="qd-header" role="banner">
        <div className="qd-mark">VYUH</div>
        <nav className="qd-nav">
          <a href="#controls" className="qd-tab qd-tab-on">Controls</a>
          <a href="#accounts" className="qd-tab">Accounts</a>
        </nav>
        <div className="m num qd-updated">{updated ? `Updated ${stamp(updated)}` : "Not published yet"}</div>
        <form action="/api/auth/logout" method="post"><button className="qd-signout">Sign out</button></form>
      </div>

      {snap == null ? <p className="qd-warn">The account figures cannot be read right now.</p>
        : snapAge != null && snapAge > STALE_SECONDS
          ? <p className="qd-warn">Stale: the account figures are {Math.round(snapAge / 60)} min old. They are not live.</p> : null}
      {grid == null ? <p className="qd-warn">The sleeve controls cannot be read right now.</p>
        : gridAge != null && gridAge > GRID_STALE_SECONDS
          ? <p className="qd-warn">Stale: the sleeve states were published {Math.round(gridAge / 60)} min ago. Switches are off until the VM reports again.</p> : null}

      <div className="qd-tiles">
        <div className="qd-tile"><div className="qd-tile-k m">Equity, all accounts</div><div className="qd-tile-v num">{usd(t.equity, false)}</div></div>
        <div className="qd-tile"><div className="qd-tile-k m">Accounts</div><div className="qd-tile-v num">{t.accounts}</div></div>
        <div className="qd-tile"><div className="qd-tile-k m">Sleeves on</div><div className="qd-tile-v num">{t.sleevesOn}</div></div>
        <div className={`qd-tile${t.waiting ? " qd-tile-wait" : ""}`}>
          <div className="qd-tile-k">Waiting for your yes</div><div className="qd-tile-v num">{t.waiting}</div>
        </div>
      </div>

      {w ? <Banner w={w} grid={grid} now={now} /> : last ? <LastDone last={last} grid={grid} /> : null}

      <h2 id="controls" className="qd-h2">Sleeve controls</h2>
      <p className="m qd-lede">
        {grid?.features?.includes("batch")
          ? "Set any switches and sizes, then press Apply once. The changes are checked together and need one Telegram yes. Each takes effect at its sleeve's next cycle."
          : "Switch a sleeve on or off for an account. Each change needs your Telegram yes and takes effect at the sleeve's next cycle."}
      </p>
      {sent ? <p className="qd-lede w" role="status">The names were sent. They show here within about a minute; a name that cannot be used is told on Telegram.</p> : null}
      {grid ? <Controls g={grid} w={w} lastId={lastId} blocked={gridAge == null || gridAge > GRID_STALE_SECONDS
        ? `The VM has not reported for ${gridAge == null ? "an unknown time" : `${Math.round(gridAge / 60)} min`}; switches wait until it does` : null} /> : null}

      <h2 id="accounts" className="qd-h2 qd-h2-acc">Accounts</h2>
      <div className="qd-cards">
        {cards(snap, grid).map((c) => (
          <section key={c.label} className="qd-card">
            <div className="qd-card-head">
              <div className="qd-card-label">{nameOf(grid, c.label) ?? c.label}{nameOf(grid, c.label) ? <span className="qd-code">{c.label}</span> : null}</div>
              {c.since ? <div className="m qd-small">since {dayMonth(c.since)}</div> : null}
            </div>
            <div className="qd-card-eq num">{usd(c.equity)}</div>
            <div className="num qd-card-ret">
              {c.ret != null ? <span className={tone(c.ret)}>{signedPct(c.ret)} since start</span> : null}
              {c.twr ? <span className="m qd-block">{signedPct(c.twr.value)} from {dayMonth(c.twr.from)}</span> : null}
            </div>
            {c.rows ? (
              <div className="qd-card-rows">
                {c.rows.map((r) => (
                  <div key={r.name} className="num qd-row"><span className="m">{r.name}</span><span className={tone(r.value)}>{signedUsd(r.value)}</span></div>
                ))}
              </div>
            ) : (
              <div className="m qd-card-rows qd-card-none">Results by sleeve appear after this account&apos;s first full day of fills.</div>
            )}
          </section>
        ))}
      </div>
      <p className="m qd-foot">Sleeve figures are net of each sleeve&apos;s own fees and funding, with open positions at the current mark.</p>
    </div>
  );
}
