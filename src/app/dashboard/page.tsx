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
import { allItems, allSizeable, GRID_KEY, LASTREQ_COOKIE, readJson, RESULT_PREFIX, SIZES, sizeable, UUID4, weekendable, type Grid, type Result,
  type Weekend } from "@/lib/dash/panel";
import { readSnapshot, type Snapshot } from "@/lib/dash/snapshot";
import {
  cards, cellUi, dayMonth, signedPct, signedUsd, SLEEVE_SUB, stamp, tiles, tone, usd, waitingOf, type Waiting,
} from "@/lib/dash/view";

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

function Banner({ w, grid, now }: { w: Waiting; grid: Grid | null; now: number }) {
  const isAll = w.account === "all"; // PR-160 go note 8: one request naming several switches
  const z = w.size != null ? ` ${w.size}x` : ""; // round 2: the size the yes must name
  const wk = !isAll && w.weekend ? ` ${w.weekend}` : ""; // go note 9 s1: the gold weekend the yes must name
  const what = (isAll ? `All · ${w.sleeve} → ${w.on ? "On" : "Off"}`
    : w.account ? `${w.account} · ${grid ? sleeveTitle(grid, w.sleeve) : w.sleeve} → ${w.on ? "On" : "Off"}` : "Request filed")
    + (wk ? `, weekend of Fri ${dayMonth(w.weekend!)}` : "") + (z ? ` at${z}` : "");
  let text: string;
  if (w.kind === "yes") {
    const left = Math.max(0, Math.ceil((Date.parse(w.expiresAt!) / 1000 - now) / 60));
    const yes = (isAll ? `yes ${w.code} all ${w.n} ${w.on ? "on" : "off"}` : `yes ${w.code} ${w.account} ${w.sleeve} ${w.on ? "on" : "off"}${wk}`) + z;
    text = `Reply on Telegram to the panel bot: ${yes}. ` +
      `This request expires at ${w.expiresAt!.slice(11, 16)} UTC (in ${left} ${left === 1 ? "minute" : "minutes"}).`;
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

function LastDone({ last }: { last: Result }) {
  return (
    <p className="qd-last m">
      {/* PR-160 go note 2 Part A: a request refused before it is read (e.g. at the token check) carries no account or
          sleeve; say so instead of showing "undefined undefined off". */}
      Last request: {last.account && last.sleeve ? `${last.account} ${last.sleeve} ${last.on ? "on" : "off"}` : "your switch"},{" "}
      {last.status}
      {last.why ? ` (${last.why})` : ""} · {stamp(last.at)}
    </p>
  );
}

// PR-160 go note 8: "All on" / "All off" for one account or every open account. Shown only while the VM's grid
// advertises "all"; each press names the cells not already in that state, and the VM asks one Telegram yes for them all.
function AllForms({ g, scope, w, blocked, label }: { g: Grid; scope: string; w: Waiting | null; blocked: string | null; label: string }) {
  return (
    <div className="qd-all">
      {(["on", "off"] as const).map((d) => {
        const its = allItems(g, scope, d === "on");
        const n = its.length;
        const off = !!w || !!blocked || n === 0;
        // go note 11 item 4a: "All on" may carry one size for its sized sleeves; the default "as set" sends none, so the
        // request, nonce and yes stay byte for byte as before unless a size is picked
        const sel = d === "on" && !off && allSizeable(g, its) ? (
          <select name="size" className="qd-size" defaultValue=""
            aria-label={`Size for the sized sleeves turned on for ${label}`} title="Size for the sized sleeves: a share of the $1,000 cap">
            <option value="">as set</option>
            {SIZES.map((x) => <option key={x} value={String(x)}>{x}x</option>)}
          </select>
        ) : null;
        const why = w ? "Another request is waiting" : blocked ? blocked : n === 0 ? `Nothing to switch ${d}` : `${n} switch${n === 1 ? "" : "es"}, one Telegram yes`;
        return (
          <form key={d} method="post" action="/api/panel/switch-all">
            <input type="hidden" name="scope" value={scope} />
            <input type="hidden" name="on" value={d} />
            {sel}
            <button type="submit" className="qd-allbtn" disabled={off} title={why}
              aria-label={`Turn every switchable sleeve ${d} for ${label}${off ? ` (${why})` : ""}`}>All {d}{n ? ` (${n})` : ""}</button>
          </form>
        );
      })}
    </div>
  );
}

// PR-160 go note 9 s1: what one gold weekend is -- the Friday, the expiry the ladder sells and whether Delta lists it.
function WeekendLine({ k, lead }: { k: Weekend; lead: string }) {
  const listed = k.listed === true ? "listed" : k.listed === false ? "not listed yet" : "listing unknown";
  return (
    <div className="m qd-sub" title={k.text || undefined}>
      {lead} Fri {dayMonth(k.friday)} only · expiry {k.expiry_code ?? "—"} {listed}
      {k.lots?.atm_per_side != null ? ` · ATM ${k.lots.atm_per_side}+${k.lots.atm_per_side} lots` : ""}
    </div>
  );
}

function NextWeekend({ a, sleeve, title, k, disabled }: { a: string; sleeve: string; title: string; k: Weekend; disabled: boolean }) {
  const on = !!k.armed;
  const knob = (
    <button type={disabled ? "button" : "submit"} className={`tg${on ? " on" : ""}`} aria-pressed={on} disabled={disabled}
      aria-label={`${on ? "Cancel" : "Arm"} ${title.toLowerCase()} for ${a}, weekend of Friday ${dayMonth(k.friday)}`}
      title={k.text || undefined}><i /></button>
  );
  const lab = <span className={on ? "" : "m"}>Next: Fri {dayMonth(k.friday)}{on ? " (armed)" : ""}</span>;
  return disabled ? <div className="c">{knob}{lab}</div> : (
    <form method="post" action="/api/panel/switch" className="c">
      <input type="hidden" name="account" value={a} />
      <input type="hidden" name="sleeve" value={sleeve} />
      <input type="hidden" name="on" value={on ? "off" : "on"} />
      <input type="hidden" name="weekend" value={k.friday} />
      {knob}{lab}
    </form>
  );
}

function Grid_({ g, w, blocked }: { g: Grid; w: Waiting | null; blocked: string | null }) {
  const accts = g.accounts.filter((a) => a.status === "open");
  const all = !!g.features?.includes("all");
  const colW = `${Math.floor(76 / Math.max(1, accts.length))}%`;
  return (
    <>
    {all ? (
      <div className="qd-allrow">
        <span className="m">All accounts</span>
        <AllForms g={g} scope="*" w={w} blocked={blocked} label="every account" />
      </div>
    ) : null}
    <div className="qd-tablebox">
      <table className="t">
        <thead>
          <tr>
            <th scope="col" style={{ width: "24%" }}>Sleeve</th>
            {accts.map((a) => <th key={a.label} scope="col" style={{ width: colW }}>{a.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {g.sleeves.map((s) => (
            <tr key={s.key}>
              <th scope="row">
                <div className="qd-sleeve">{s.title}</div>
                {SLEEVE_SUB[s.key] ? <div className="m qd-sub">{SLEEVE_SUB[s.key]}</div> : null}
              </th>
              {accts.map((a) => {
                const u = cellUi(s, g.cells[a.label]?.[s.key], a, w, blocked);
                if (u.kind === "text") return <td key={a.label}><span className="m">{u.label}</span></td>;
                const aria = `${a.label} ${s.title.toLowerCase()}, ${u.label.toLowerCase()}`;
                const knob = (
                  <button type={u.disabled ? "button" : "submit"} className={`tg${u.on ? " on" : ""}${u.wait ? " wait" : ""}`}
                    aria-pressed={u.on} aria-label={u.disabled ? aria : `Turn ${s.title.toLowerCase()} ${u.next} for ${a.label}`}
                    disabled={u.disabled} title={u.hint || undefined}><i /></button>
                );
                const lab = <span className={u.wait ? "w" : u.on ? "" : "m"}>{u.label}</span>;
                // PR-160 go note 8 round 2: the size beside "on" (0.25x-1x inside the $1,000 cap), only with "size"
                const cur = g.cells[a.label]?.[s.key]?.size;
                const sel = !u.disabled && u.next === "on" && sizeable(g, a.label, s.key) ? (
                  <select name="size" className="qd-size" defaultValue={String(cur ?? 1)}
                    aria-label={`Size for ${s.title.toLowerCase()} on ${a.label}`} title="Size: a share of the $1,000 cap">
                    {SIZES.map((x) => <option key={x} value={String(x)}>{x}x</option>)}
                  </select>
                ) : null;
                // PR-160 go note 9 s1: a per-weekend gold cell names its weekend: the switch arms (or cancels) the coming
                // weekend only; the weekend after it has its own small switch (an advance arm)
                const cw = g.cells[a.label]?.[s.key];
                const wk0 = cw?.weekend && weekendable(g, a.label, s.key, cw.weekend.friday) ? cw.weekend : null;
                const wk1 = cw?.weekend_next && weekendable(g, a.label, s.key, cw.weekend_next.friday) ? cw.weekend_next : null;
                return (
                  <td key={a.label}>
                    {u.disabled ? <div className="c">{knob}{lab}</div> : (
                      <form method="post" action="/api/panel/switch" className="c">
                        <input type="hidden" name="account" value={a.label} />
                        <input type="hidden" name="sleeve" value={s.key} />
                        <input type="hidden" name="on" value={u.next} />
                        {wk0 ? <input type="hidden" name="weekend" value={wk0.friday} /> : null}
                        {knob}{sel}{lab}
                      </form>
                    )}
                    {wk0 ? <WeekendLine k={wk0} lead="Arms" /> : null}
                    {wk1 ? <NextWeekend a={a.label} sleeve={s.key} title={s.title} k={wk1} disabled={u.disabled} /> : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
        {all ? (
          <tfoot>
            <tr>
              <th scope="row"><div className="qd-sleeve">All sleeves</div></th>
              {accts.map((a) => <td key={a.label}><AllForms g={g} scope={a.label} w={w} blocked={blocked} label={a.label} /></td>)}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
    </>
  );
}

export default async function Dashboard() {
  const v = await load();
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

      {w ? <Banner w={w} grid={grid} now={now} /> : last ? <LastDone last={last} /> : null}

      <h2 id="controls" className="qd-h2">Sleeve controls</h2>
      <p className="m qd-lede">
        Switch a sleeve on or off for an account. Each change needs your Telegram yes and takes effect at the sleeve&apos;s next cycle.
      </p>
      {grid ? <Grid_ g={grid} w={w} blocked={gridAge == null || gridAge > GRID_STALE_SECONDS
        ? `The VM has not reported for ${gridAge == null ? "an unknown time" : `${Math.round(gridAge / 60)} min`}; switches wait until it does` : null} /> : null}

      <h2 id="accounts" className="qd-h2 qd-h2-acc">Accounts</h2>
      <div className="qd-cards">
        {cards(snap, grid).map((c) => (
          <section key={c.label} className="qd-card">
            <div className="qd-card-head">
              <div className="qd-card-label">{c.label}</div>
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
