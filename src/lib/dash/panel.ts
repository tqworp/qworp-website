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
import type { Item, Pending } from "./cells";

export * from "./cells";

export const GRID_KEY = "ops/dashboard/panel/grid.json";
export const RESULT_PREFIX = "ops/dashboard/panel/results/";
export const REQUEST_PREFIX = "ops/dashboard/panel/requests/"; // write-only key limited to exactly this prefix
export const SWITCH_COOKIE = "__Host-qd_switch";
export const LASTREQ_COOKIE = "__Host-qd_lastreq";

/** "|x0.5" when a size is asked, "" otherwise: String(0.5) = "0.5", String(1) = "1", as f"{x:g}" on the VM. */
const sz = (size?: number | null) => (size == null ? "" : `|x${String(size)}`);

/** "|w2026-12-25" when a weekend is named (go note 9 s1), "" otherwise. */
const wk = (weekend?: string | null) => (weekend == null ? "" : `|w${weekend}`);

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

/** PR-167 item 3: the display names, as names-<id>. Like a cancel it needs only the signed-in session: it can change words
 *  on the dashboard and in Telegram, never a switch. Every change is told on Telegram. */
export async function putNames(o: B2 & { writeKeyId: string; writeAppKey: string }, names: Record<string, string>, issuedAt: string) {
  const id = crypto.randomUUID();
  const stamp = issuedAt.replace(/[-:]/g, "");
  if (!/^\d{8}T\d{6}Z$/.test(stamp)) throw new Error("bad issued_at");
  const r = await putJson(o, `${REQUEST_PREFIX}${stamp}_names-${id}.json`, JSON.stringify({ id, names, issued_at: issuedAt }));
  if (!r.ok) throw new Error(`panel names HTTP ${r.status}`);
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

/** PR-167: must equal batch.nonce_for on the VM: sha256(id|batch|<the list's exact text>|issued_at). */
export async function nonceForBatch(p: { id: string; batch: string; issued_at: string }) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${p.id}|batch|${p.batch}|${p.issued_at}`));
  return Buffer.from(new Uint8Array(d)).toString("hex");
}

export const nonceOf = (p: Pending) => (p.batch != null ? nonceForBatch({ ...p, batch: p.batch }) : p.items ? nonceForAll({ ...p, items: p.items }) : nonceFor(p));

/** The request the sign-in callback files for the VM: one switch, or go note 8's "all". The size (and, for one switch,
 *  the weekend) go in exactly when the nonce signed them: nonceOf above and request.py on the VM both append them.
 *  PR-160 go note 11 item 4a: the "all" body used to drop the size, so an "all on 0.5x" would have failed the VM's
 *  nonce check (or never carried its size at all). */
export function requestBody(p: Pending, idToken: string): Record<string, unknown> {
  if (p.batch != null) return { id: p.id, batch: p.batch, issued_at: p.issued_at, id_token: idToken };
  const size = p.size != null ? { size: p.size } : {};
  return p.items
    ? { id: p.id, items: p.items, on: p.on, issued_at: p.issued_at, id_token: idToken, ...size }
    : { id: p.id, account: p.account, sleeve: p.sleeve, on: p.on, issued_at: p.issued_at, id_token: idToken, ...size,
        ...(p.weekend != null ? { weekend: p.weekend } : {}) };
}

export const isoSeconds = (ms: number) => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(".000Z", "Z");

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
