// PR-153 (r3) control panel. The website never reaches the VM and never decides anything:
//  - it shows the grid the VM publishes (ops/dashboard/panel/grid.json, read with the dashboard's read-only key);
//  - a switch is a request object written to ops/dashboard/panel/requests/<time>_<id>.json with a separate WRITE-ONLY key limited to
//    that prefix, carrying a fresh Google ID token whose nonce is sha256(id|account|sleeve|on|issued_at): the token
//    signs exactly that one switch. The VM verifies the token, spends the id, runs pre-flight and asks the founder on
//    Telegram; only the founder's exact yes makes it live. A request carries no floor or template (those stay code changes);
//    PR-160 go note 8 round 2: an "on" may carry the panel's size (0.25x-1x inside the $1,000 cap) for a cell that shows
//    one, only while the grid advertises "size"; the nonce then signs it too (...|issued_at|x0.5).
//    PR-160 go note 9 s1: a gold switch names its weekend (the Friday) while the grid advertises "weekend" and the cell is
//    per-weekend; the nonce then signs it too (...|x0.5|w2026-12-25) and the Telegram yes names it.
//  - the VM's verdict is ops/dashboard/panel/results/<id>.json, shown on the page.
import { AwsClient } from "aws4fetch";
import { SignJWT, jwtVerify } from "jose";

export const GRID_KEY = "ops/dashboard/panel/grid.json";
export const RESULT_PREFIX = "ops/dashboard/panel/results/";
export const REQUEST_PREFIX = "ops/dashboard/panel/requests/"; // write-only key limited to exactly this prefix
export const SWITCH_COOKIE = "__Host-qd_switch";
export const LASTREQ_COOKIE = "__Host-qd_lastreq";

export type Cell = {
  state: string;
  switchable: boolean;
  size_rule?: string | null;
  last?: unknown;
  open?: { symbol: string; size: number }[] | null;
  note?: string | null;
  size?: number | null; // PR-160 go note 8 round 2: the multiplier the sleeve runs at now (sizeable cells only)
  // PR-160 go note 9 s1: gold armed per weekend -- the coming weekend (the cell's switch) and the one after it
  per_weekend?: boolean;
  weekend?: Weekend | null;
  weekend_next?: Weekend | null;
};
export type Weekend = { friday: string; expiry?: string | null; expiry_code?: string | null; listed?: boolean | null;
  armed?: boolean; record?: string | null; text?: string | null; margin_need_usd?: number | null;
  lots?: { atm_per_side?: number; rung_leg?: number; long_per_side?: number } | null };
export type Grid = {
  at: string;
  accounts: { label: string; status: string; founder: boolean; key_kinds?: string[] }[];
  sleeves: { key: string; title: string; switchable: boolean }[];
  cells: Record<string, Record<string, Cell>>;
  venue?: Record<string, { equity: number | null; unclaimed?: Record<string, unknown> }>;
  features?: string[]; // PR-158: "cancel" once the VM reads Cancel requests; PR-160 go note 8: "all" (one request, several switches);
  // round 2: "size" (the 0.25x-1x selector beside "on")
  sized?: string[];
  sizes?: Record<string, number[]>; // PR-164 go note 6 part 2: a sleeve with its own sizes (gold: up to 1.5x)
};
export type Result = { id: string; status: string; at: string; why?: string; account?: string; sleeve?: string; on?: boolean;
  code?: string; done?: string[]; live_at?: string; expires_at?: string; preflight?: { check: string; level: string; why: string }[];
  n?: number | null; items?: Item[]; not_run?: string[]; size?: number | null; weekend?: string | null };
export type Item = { account: string; sleeve: string };
/** One switch (account + sleeve), or PR-160 go note 8's "all": items set, account "all", sleeve "". */
export type Pending = { id: string; account: string; sleeve: string; on: boolean; issued_at: string; state: string; verifier: string;
  items?: Item[]; size?: number; weekend?: string };

/** PR-160 go note 8 round 2: the panel's sizes (request.SIZES on the VM). */
export const SIZES = [0.25, 0.5, 0.75, 1] as const;
/** PR-164 go note 6 part 2 (founder 25 Dec): gold alone goes to 1.5x. The larger size shows, and is accepted, only while
 *  the VM's grid names it for gold (grid.sizes.gold), so an older VM is never asked for a size it refuses. */
const EXTRA_SIZES: Record<string, readonly number[]> = { gold: [1.5] };
export function sizesFor(g: Grid, sleeve: string): readonly number[] {
  const extra = (EXTRA_SIZES[sleeve] ?? []).filter((x) => g.sizes?.[sleeve]?.includes(x));
  return [...SIZES, ...extra];
}
/** "|x0.5" when a size is asked, "" otherwise: String(0.5) = "0.5", String(1) = "1", as f"{x:g}" on the VM. */
const sz = (size?: number | null) => (size == null ? "" : `|x${String(size)}`);

/** "|w2026-12-25" when a weekend is named (go note 9 s1), "" otherwise. */
const wk = (weekend?: string | null) => (weekend == null ? "" : `|w${weekend}`);

/** Go note 9 s1: a gold cell's weekend may be named only while the grid advertises "weekend", on a per-weekend cell,
 *  and only as the cell's coming weekend or the one after it. */
export function weekendable(g: Grid, account: string, sleeve: string, friday: string): boolean {
  const c = g.cells[account]?.[sleeve];
  return !!g.features?.includes("weekend") && sleeve === "gold" && !!c?.per_weekend && askable(g, account, sleeve)
    && (c.weekend?.friday === friday || c.weekend_next?.friday === friday);
}

/** The form's weekend: null (none named), a YYYY-MM-DD date, or undefined (anything else: refused by the caller). */
export function parseWeekend(v: FormDataEntryValue | null): string | null | undefined {
  if (v == null || v === "") return null;
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined;
}

/** A size selector shows only while the grid advertises "size", on a cell that carries its current size. */
export function sizeable(g: Grid, account: string, sleeve: string): boolean {
  const c = g.cells[account]?.[sleeve];
  return !!g.features?.includes("size") && typeof c?.size === "number" && askable(g, account, sleeve);
}

/** The form's size: one of `allowed` (SIZES unless the sleeve has more), or null (no size asked). Anything else is
 *  refused by the caller. */
export function parseSize(v: FormDataEntryValue | null, allowed: readonly number[] = SIZES): number | null | undefined {
  if (v == null || v === "") return null;
  const n = Number(v);
  return allowed.includes(n) ? n : undefined;
}

type B2 = { b2Endpoint: string; b2Region: string; b2Bucket: string; b2KeyId: string; b2AppKey: string };
const url = (o: B2, key: string) => `${o.b2Endpoint.replace(/\/$/, "")}/${encodeURIComponent(o.b2Bucket)}/${key}`;
const client = (o: B2, id: string, secret: string) =>
  new AwsClient({ accessKeyId: id, secretAccessKey: secret, service: "s3", region: o.b2Region });

export async function readJson<T>(o: B2, key: string): Promise<T | null> {
  const r = await client(o, o.b2KeyId, o.b2AppKey).fetch(url(o, key), { method: "GET", cache: "no-store" } as RequestInit);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`panel read HTTP ${r.status}`);
  return (await r.json()) as T;
}

/** PR-159 go note 5 item 3: B2 refuses a PUT without Content-Length (HTTP 411). aws4fetch's own fetch() hands Node a
 *  Request object, whose body goes out as a chunked stream with no length. So sign the request, then send the body
 *  as a plain string: fetch then sets Content-Length itself. The signature covers the body's sha256 either way. */
async function putJson(o: B2 & { writeKeyId: string; writeAppKey: string }, key: string, text: string) {
  const signed = await client(o, o.writeKeyId, o.writeAppKey).sign(url(o, key), {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: text,
  });
  return fetch(signed.url, { method: "PUT", headers: signed.headers, body: text, cache: "no-store" } as RequestInit);
}

export async function putRequest(o: B2 & { writeKeyId: string; writeAppKey: string }, body: Record<string, unknown>) {
  const id = String(body.id);
  if (!UUID4.test(id)) throw new Error("bad id");
  const stamp = String(body.issued_at).replace(/[-:]/g, ""); // 2026-12-23T12:39:30Z -> 20261223T123930Z (VM lists by time)
  if (!/^\d{8}T\d{6}Z$/.test(stamp)) throw new Error("bad issued_at");
  const r = await putJson(o, `${REQUEST_PREFIX}${stamp}_${id}.json`, JSON.stringify(body));
  if (!r.ok) throw new Error(`panel request HTTP ${r.status}`);
}

/** PR-158 item 5: the dashboard's Cancel. requests/<time>_cancel-<cid>.json = {id: cid, cancel: <the waiting request's
 *  id>, issued_at}. The VM drops that request if it has not run yet; a cancel can never start or change a switch. */
export async function putCancel(o: B2 & { writeKeyId: string; writeAppKey: string }, target: string, issuedAt: string) {
  if (!UUID4.test(target)) throw new Error("bad target");
  const cid = crypto.randomUUID();
  const stamp = issuedAt.replace(/[-:]/g, "");
  if (!/^\d{8}T\d{6}Z$/.test(stamp)) throw new Error("bad issued_at");
  const r = await putJson(o, `${REQUEST_PREFIX}${stamp}_cancel-${cid}.json`,
    JSON.stringify({ id: cid, cancel: target, issued_at: issuedAt }));
  if (!r.ok) throw new Error(`panel cancel HTTP ${r.status}`);
}

export const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Must equal request.nonce_for on the VM (qworp_panel/request.py). */
export async function nonceFor(p: { id: string; account: string; sleeve: string; on: boolean; issued_at: string; size?: number | null;
  weekend?: string | null }) {
  const s = `${p.id}|${p.account}|${p.sleeve}|${p.on ? "on" : "off"}|${p.issued_at}${sz(p.size)}${wk(p.weekend)}`;
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Buffer.from(new Uint8Array(d)).toString("hex");
}

/** PR-160 go note 8: must equal request.nonce_for_all on the VM: sha256(id|all|A1:straddle,A3:hand_copy|on|issued_at),
 *  items in order. The token then signs exactly this list and direction. */
export async function nonceForAll(p: { id: string; items: Item[]; on: boolean; issued_at: string; size?: number | null }) {
  const s = `${p.id}|all|${p.items.map((i) => `${i.account}:${i.sleeve}`).join(",")}|${p.on ? "on" : "off"}|${p.issued_at}${sz(p.size)}`;
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Buffer.from(new Uint8Array(d)).toString("hex");
}

export const nonceOf = (p: Pending) => (p.items ? nonceForAll({ ...p, items: p.items }) : nonceFor(p));

/** The request the sign-in callback files for the VM: one switch, or go note 8's "all". The size (and, for one switch,
 *  the weekend) go in exactly when the nonce signed them: nonceOf above and request.py on the VM both append them.
 *  PR-160 go note 11 item 4a: the "all" body used to drop the size, so an "all on 0.5x" would have failed the VM's
 *  nonce check (or never carried its size at all). */
export function requestBody(p: Pending, idToken: string): Record<string, unknown> {
  const size = p.size != null ? { size: p.size } : {};
  return p.items
    ? { id: p.id, items: p.items, on: p.on, issued_at: p.issued_at, id_token: idToken, ...size }
    : { id: p.id, account: p.account, sleeve: p.sleeve, on: p.on, issued_at: p.issued_at, id_token: idToken, ...size,
        ...(p.weekend != null ? { weekend: p.weekend } : {}) };
}

/** Go note 11 item 4a: an "all on" may carry a size only while the grid advertises "size" and at least one of its items
 *  is a sized cell (the VM: check_size, "an all request's size applies to its sizeable items and needs at least one"). */
export function allSizeable(g: Grid, items: Item[]): boolean {
  return items.some((i) => sizeable(g, i.account, i.sleeve));
}

export const MAX_ITEMS = 60; // the VM refuses more (request.py MAX_ITEMS)
const ON_STATE = new Set(["on", "armed", "live", "halted"]);

/** PR-160 go note 8: the switches an "all on" / "all off" press names: every askable cell of the account (or of every
 *  open account for "*") whose state is not already the one asked. "On" from off or dry; "off" from on or halted.
 *  The VM checks each again, pre-flights them together and asks one Telegram yes. */
export function allItems(g: Grid, scope: string, on: boolean): Item[] {
  const accts = g.accounts.filter((a) => a.status === "open" && (scope === "*" || a.label === scope));
  const out: Item[] = [];
  for (const a of accts)
    for (const s of g.sleeves) {
      const c = g.cells[a.label]?.[s.key];
      if (!c || !c.switchable || !askable(g, a.label, s.key) || c.state === "not set up" || c.state === "unknown") continue;
      if (on ? !ON_STATE.has(c.state) : ON_STATE.has(c.state)) out.push({ account: a.label, sleeve: s.key });
    }
  return out;
}

export const isoSeconds = (ms: number) => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(".000Z", "Z");

/** Only a switchable sleeve of an open account in the current grid may be asked for; anything else is refused here
 *  too (the VM checks again). */
export function askable(g: Grid, account: string, sleeve: string): boolean {
  const a = g.accounts.find((x) => x.label === account);
  const s = g.sleeves.find((x) => x.key === sleeve);
  return !!a && a.status === "open" && !!s && s.switchable && !!g.cells[account]?.[sleeve];
}

const key = (secret: string) => Uint8Array.from(Buffer.from(secret, "base64"));

export async function sealPending(secret: string, p: Pending, now: number) {
  return new SignJWT({ p }).setProtectedHeader({ alg: "HS256" }).setAudience("qworp-panel-switch").setIssuedAt(now)
    .setExpirationTime(now + 600).sign(key(secret));
}

export async function openPending(secret: string, tok: string | undefined, now: number): Promise<Pending | null> {
  if (!tok) return null;
  try {
    const { payload } = await jwtVerify(tok, key(secret), { audience: "qworp-panel-switch", algorithms: ["HS256"],
      currentDate: new Date(now * 1000) });
    return payload.p as Pending;
  } catch {
    return null;
  }
}
