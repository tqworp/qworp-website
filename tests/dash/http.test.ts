// PR-136 Part B integration test: a production build (`next build` first), started with fake settings and a mock
// bucket. Checks: signed-out and expired sessions get the site's ordinary 404 (no data, no names, no hint); a valid
// session gets the page, read server-side; nothing is cacheable or indexable; no setting reaches the browser; names
// appear in no URL, header or log; sign-in attempts are rate-limited.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import http from "node:http";
import { issue } from "@/lib/dash/session";
import { fixture, fixture156, FAKE_NAME, panelGrid } from "./fixture";
import { allItems, nonceFor, nonceForAll, nonceForBatch, openPending, type Grid } from "@/lib/dash/panel";

const PORT = 3999, B2PORT = 3998, BASE = `http://127.0.0.1:${PORT}`;
const SECRET = Buffer.alloc(48, 3).toString("base64");
const ENV = {
  DASH_BASE_URL: BASE, DASH_GOOGLE_CLIENT_ID: "fake-client-id-123", DASH_GOOGLE_CLIENT_SECRET: "FAKE-GOOGLE-SECRET-xyz",
  DASH_ALLOWED_EMAIL: "founder@example.com", DASH_SESSION_SECRET: SECRET, DASH_B2_ENDPOINT: `http://127.0.0.1:${B2PORT}`,
  DASH_B2_REGION: "us-west-004", DASH_B2_BUCKET: "fake-bucket-name", DASH_B2_KEY_ID: "FAKEKEYID0001",
  DASH_B2_APP_KEY: "FAKE-B2-APP-KEY-secret", DASH_PANEL_B2_KEY_ID: "FAKEPANELWRITE01", DASH_PANEL_B2_APP_KEY: "FAKE-PANEL-WRITE-secret",
};
const SECRETS = [ENV.DASH_GOOGLE_CLIENT_SECRET, SECRET, ENV.DASH_B2_KEY_ID, ENV.DASH_B2_APP_KEY, ENV.DASH_B2_BUCKET,
  ENV.DASH_B2_ENDPOINT, "founder@example.com", ENV.DASH_PANEL_B2_KEY_ID, ENV.DASH_PANEL_B2_APP_KEY];
let srv: ChildProcess, b2: http.Server, logs = "";
let served: object = fixture;
let gridNames: Record<string, string> | undefined; // PR-167 item 3
let gridFeatures: string[] = ["cancel"]; // PR-160 go note 8: "all" switched on by its own tests below
const b2Requests: { url: string; auth: string }[] = [];
const puts: { url: string; body: string }[] = [];
const WAIT_ID = "3f2b6c1e-9a4d-4b7e-8c21-5d6e7f8a9b0c";
const REFUSED_ID = "7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f"; // PR-160 go note 2 Part A: refused at the token check
const waitResult = { id: WAIT_ID, status: "waiting for the founder's Telegram yes", at: "2026-12-23T12:31:05Z", account: "A3",
  sleeve: "hand_copy", on: false, code: "K7Q2", expires_at: "2026-12-23T12:41:05Z" };
const now = () => Math.floor(Date.now() / 1000);

beforeAll(async () => {
  b2 = http.createServer((req, res) => {
    b2Requests.push({ url: req.url || "", auth: String(req.headers.authorization || "") });
    if (req.url === "/fake-bucket-name/ops/dashboard/snapshot.json" && String(req.headers.authorization).startsWith("AWS4-HMAC-SHA256")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ...served, generated_at: new Date().toISOString() }));
    } else if (req.url === "/fake-bucket-name/ops/dashboard/panel/grid.json" && String(req.headers.authorization).startsWith("AWS4-HMAC-SHA256")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ...panelGrid, features: gridFeatures, ...(gridNames ? { names: gridNames } : {}), at: new Date().toISOString().replace(/\.\d+Z$/, "Z") }));
    } else if (req.url === `/fake-bucket-name/ops/dashboard/panel/results/${WAIT_ID}.json` && String(req.headers.authorization).startsWith("AWS4-HMAC-SHA256")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(waitResult));
    } else if (req.url === `/fake-bucket-name/ops/dashboard/panel/results/${REFUSED_ID}.json` && String(req.headers.authorization).startsWith("AWS4-HMAC-SHA256")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: REFUSED_ID, status: "refused", at: "2026-12-20T09:39:18Z", why: "token: not the allowed Google account" }));
    } else if (req.method === "PUT" && (req.url || "").startsWith("/fake-bucket-name/ops/dashboard/panel/requests/")
      && String(req.headers.authorization).includes(ENV.DASH_PANEL_B2_KEY_ID)) {
      let body = ""; req.on("data", (d) => (body += d));
      req.on("end", () => { puts.push({ url: req.url || "", body }); res.writeHead(200); res.end(); });
    } else { res.writeHead(403); res.end(); }
  }).listen(B2PORT);
  srv = spawn("npx", ["next", "start", "-p", String(PORT), "-H", "127.0.0.1"], { env: { ...process.env, ...ENV } });
  srv.stdout?.on("data", (d) => (logs += d)); srv.stderr?.on("data", (d) => (logs += d));
  for (let i = 0; i < 120; i++) {
    try { await fetch(BASE + "/"); return; } catch { await new Promise((r) => setTimeout(r, 500)); }
  }
  throw new Error("next start did not come up");
});
afterAll(() => { srv?.kill(); b2?.close(); });

const get = (path: string, cookie?: string) =>
  fetch(BASE + path, { redirect: "manual", headers: cookie ? { cookie } : {} });
const sess = async (iat: number, last: number) => `__Host-qd_session=${await issue(SECRET, iat, last)}`;
const strip = (s: string) => s.replace(/"buildId":"[^"]*"/g, "").replace(/\/_next\/static\/[^"']+/g, "");

describe("signed out", () => {
  it("gets the site's ordinary 404: same status, body and caching as a page that does not exist", async () => {
    const [d, n] = await Promise.all([get("/dashboard"), get("/no-such-page-at-all")]);
    expect(d.status).toBe(404); expect(n.status).toBe(404);
    const [db, nb] = await Promise.all([d.text(), n.text()]);
    expect(strip(db)).toBe(strip(nb));
    expect(d.headers.get("cache-control")).toBe(n.headers.get("cache-control"));
    expect(d.headers.get("x-robots-tag")).toBe(n.headers.get("x-robots-tag"));
    expect(db).not.toContain(FAKE_NAME); expect(db).not.toContain("Accounts");
  });
  it("PR-158 go note 1 (4): a session past 24 hours, a cleared cookie or no cookie is the same 404", async () => {
    const t = now();
    const n = strip(await (await get("/no-such-page-at-all")).text());
    for (const c of [await sess(t - 25 * 3600, t - 60), "__Host-qd_session=", undefined]) {
      const r = await get("/dashboard", c);
      expect(r.status).toBe(404); expect(strip(await r.text())).toBe(n);
    }
  });
  it("a forged cookie is the same 404", async () => {
    expect((await get("/dashboard", "__Host-qd_session=eyJhbGciOiJIUzI1NiJ9.e30.x")).status).toBe(404);
  });
  it("a refused sign-in callback says nothing", async () => {
    const r = await get("/api/auth/callback?state=x&code=y");
    expect(r.status).toBe(404); expect(await r.text()).toBe("Not Found");
  });
});

describe("signed in", () => {
  it("renders the snapshot read server-side, never cacheable or indexable, with no setting in the page", async () => {
    const t = now();
    const r = await get("/dashboard", await sess(t - 60, t - 30));
    expect(r.status).toBe(200);
    const html = await r.text();
    expect(html).not.toContain(FAKE_NAME); expect(html).toContain("Accounts");          // PR-158: account labels only
    expect(html).toContain("Daily straddle"); expect(html.replace(/<!-- -->/g, "")).toContain("\u2212$50.00");
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect(r.headers.get("x-robots-tag")).toContain("noindex");
    expect(html).toContain('name="robots" content="noindex');
    for (const s of SECRETS) expect(html).not.toContain(s);
    expect(b2Requests.at(-1)?.auth.startsWith("AWS4-HMAC-SHA256")).toBe(true);    // read server-side, signed
    const setc = r.headers.get("set-cookie") || "";
    expect(setc).toContain("__Host-qd_session="); expect(setc).toMatch(/HttpOnly/i); expect(setc).toMatch(/Secure/i);
    expect(setc).toMatch(/SameSite=Lax/i); expect(setc).not.toContain(FAKE_NAME);
  });
  it("PR-158: the design's own header (Controls, Accounts; no Activity), public header and footer hidden by dashboard-only CSS", async () => {
    const t = now();
    const html = await (await get("/dashboard", await sess(t - 60, t - 30))).text();
    expect(html).toContain('class="qd-header"'); expect(html).toContain(">VYUH<");
    expect(html).toContain('href="#controls"'); expect(html).toContain('href="#accounts"');
    expect(html).not.toMatch(/Activity/); expect(html).not.toContain('href="/dashboard/panel"');
    const css = await Promise.all([...html.matchAll(/href="(\/_next\/static\/[^"]+\.css)"/g)].map(async (m) => (await get(m[1])).text()));
    const all = css.join("\n").replace(/\s+/g, "");
    expect(all).toMatch(/body:has\(\.qd\)header:not\(\.qd-header\)(,body:has\(\.qd\)footer)?\{display:none/);
    expect(all).toContain(".qd.tg.oni{background:#a78bfa"); expect(all).toContain("table-layout:fixed"); expect(all).toContain("min-width:1060px"); // PR-167 item 1
    const nf = await (await get("/no-such-page-at-all")).text();               // the public 404 loads no dashboard CSS
    const nfCss = await Promise.all([...nf.matchAll(/href="(\/_next\/static\/[^"]+\.css)"/g)].map(async (m) => (await get(m[1])).text()));
    expect(nfCss.join("\n")).not.toContain("body:has(.qd)");
  });

  it("PR-158: tiles, then the sleeve grid, then one accounts table (PR-167) with labels only (no names), sleeve results net of own fees", async () => {
    served = fixture156;
    try {
      const t = now();
      const html = (await (await get("/dashboard", await sess(t - 60, t - 30))).text()).replace(/<!-- -->/g, "");
      expect(html.indexOf("Equity, all accounts")).toBeLessThan(html.indexOf("Sleeve controls"));
      expect(html.indexOf("Sleeve controls")).toBeLessThan(html.indexOf('id="accounts"'));
      expect(html).toContain("Waiting for your yes"); expect(html).toContain("Sleeves on");
      expect(html).not.toContain(FAKE_NAME);
      expect(html).toMatch(/<table class="t qd-acc">/); expect(html).toContain('<td class="m">12 Oct</td>');
      expect(html).toMatch(/<td class="num pos">\+4\.2%<span class="m qd-block qd-small">from 4 Dec<\/span>/);
      expect(html).toContain("Hand trades"); expect(html).toContain("+$100.25"); expect(html).toContain(">Carry<");
      expect(html).toContain('<td class="num neg">\u22129.0%</td>'); expect(html).toContain(">RSI<"); expect(html).toContain('class="num qd-gain"');
      expect(html).toContain("Sleeve figures are net of each sleeve&#x27;s own fees and funding, with open positions at the current mark.");
      const inTable = (a: string) => new RegExp(`<th scope="row"><span class="qd-name">${a}</span></th>`).test(html);
      const figures = fixture156.accounts.map((a) => a.label), all = panelGrid.accounts.map((a) => a.label);
      expect(figures.length).toBeGreaterThan(0); expect(all.some((a) => !figures.includes(a))).toBe(true);
      for (const a of new Set([...all, ...figures])) expect([a, inTable(a)]).toEqual([a, figures.includes(a)]); // go note 1: no figures, no row
    } finally {
      served = fixture;
    }
  });
  it("only toggles post, and only account, sleeve and on: no order, size or floor field", async () => {
    const t = now();
    const html = await (await get("/dashboard", await sess(t - 60, t - 30))).text();
    expect(html).toMatch(/action="\/api\/auth\/logout"/);
    const actions = [...html.matchAll(/<form[^>]*action="([^"]+)"/g)].map((m) => m[1]);
    expect(actions.every((a) => a === "/api/auth/logout" || a === "/api/panel/switch")).toBe(true);
    const inputs = html.match(/<input[^>]*>/g) || [];
    expect(inputs.every((i) => /type="hidden"/.test(i) && /name="(account|sleeve|on)"/.test(i))).toBe(true);
    expect(html).not.toMatch(/<select|<textarea/);
  });
});

describe("keep me signed in to view (PR-158 go note 1)", () => {
  const post = (path: string, body: Record<string, string>, h: Record<string, string> = {}) =>
    fetch(BASE + path, { method: "POST", redirect: "manual", body: new URLSearchParams(body),
      headers: { "content-type": "application/x-www-form-urlencoded", ...h } });
  const maxAge = (setc: string) => {                       // this cookie's own attributes (Expires holds a comma)
    const own = setc.slice(setc.indexOf("__Host-qd_session=")).split(/,\s*__Host-/)[0];
    return Number(own.match(/Max-Age=(\d+)/i)?.[1]);
  };
  it("(1) a signed session cookie for 24 hours: HttpOnly, Secure, SameSite=Lax; reopening a day-old unused session needs no sign-in", async () => {
    const t = now();
    const fresh = await get("/dashboard", await sess(t - 5, t - 5));
    expect(fresh.status).toBe(200);
    const setc = fresh.headers.get("set-cookie") || "";
    expect(setc).toMatch(/HttpOnly/i); expect(setc).toMatch(/Secure/i); expect(setc).toMatch(/SameSite=Lax/i);
    expect(maxAge(setc)).toBeGreaterThan(24 * 3600 - 60); expect(maxAge(setc)).toBeLessThanOrEqual(24 * 3600);
    const old = await get("/dashboard", await sess(t - 23 * 3600, t - 23 * 3600));   // signed in 23 h ago, not used since
    expect(old.status).toBe(200);
    expect(maxAge(old.headers.get("set-cookie") || "")).toBeLessThanOrEqual(3600);    // never extended past 24 h
    const again = await get("/dashboard", await sess(t - 2 * 3600, t - 2 * 3600));     // the old 30-min idle cut is gone
    expect(again.status).toBe(200);
  });
  it("(2) the viewing session alone files no switch: a toggle only starts a fresh Google sign-in with its nonce", async () => {
    const t = now(), before = puts.length;
    const r = await post("/api/panel/switch", { account: "A3", sleeve: "hand_copy", on: "on" },
      { cookie: await sess(t - 60, t - 30), origin: BASE, "x-forwarded-for": "192.0.2.61" });
    expect(r.status).toBe(303); expect(new URL(r.headers.get("location") || "").origin).toBe("https://accounts.google.com");
    expect(new URL(r.headers.get("location") || "").searchParams.get("nonce")).toMatch(/^[0-9a-f]{64}$/);
    const cb = await get("/api/auth/callback?state=x&code=y", await sess(t - 60, t - 30));   // a session is no switch sign-in
    expect(cb.status).toBe(404);
    expect(puts.length).toBe(before);
  });
  it("(3) sign out clears the session cookie at once, and the page is the 404 right after", async () => {
    const t = now();
    const r = await post("/api/auth/logout", {}, { cookie: await sess(t - 60, t - 30) });
    expect(r.status).toBe(303);
    const setc = r.headers.get("set-cookie") || "";
    expect(setc).toMatch(/__Host-qd_session=;/); expect(maxAge(setc)).toBe(0);
    expect((await get("/dashboard", "__Host-qd_session=")).status).toBe(404);
  });
  it("(3) only the allowed email can hold one: a refused sign-in sets no session cookie", async () => {
    const r = await get("/api/auth/callback?state=x&code=y", "__Host-qd_login=s.n.v");
    expect(r.status).toBe(404); expect(r.headers.get("set-cookie") || "").not.toMatch(/__Host-qd_session=[^;]/);
  });
});

describe("site-wide", () => {
  it("robots.txt and sitemap.xml never mention it", async () => {
    expect(await (await get("/robots.txt")).text()).not.toMatch(/dashboard/i);
    expect(await (await get("/sitemap.xml")).text()).not.toMatch(/dashboard/i);
  });
  it("sign-in attempts are rate-limited (5 per 15 min per IP)", async () => {
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await fetch(BASE + "/api/auth/login", { redirect: "manual", headers: { "x-forwarded-for": "203.0.113.77" } })).status);
    expect(codes.slice(0, 5).every((c) => c === 307 || c === 302)).toBe(true);
    expect(codes[5]).toBe(429);
  });
  it("the sign-in redirect carries no name, and no URL or log line holds a name or a setting", async () => {
    const r = await fetch(BASE + "/api/auth/login", { redirect: "manual", headers: { "x-forwarded-for": "198.51.100.5" } });
    const loc = r.headers.get("location") || "";
    expect(loc.startsWith("https://accounts.google.com/")).toBe(true);
    expect(loc).not.toContain(FAKE_NAME);
    for (const q of b2Requests) expect(q.url).not.toContain(encodeURIComponent(FAKE_NAME));
    expect(logs).not.toContain(FAKE_NAME);
    for (const s of SECRETS) expect(logs).not.toContain(s);
  });
});

describe("control panel (PR-153 r3)", () => {
  const post = (path: string, body: Record<string, string>, h: Record<string, string> = {}) =>
    fetch(BASE + path, { method: "POST", redirect: "manual", body: new URLSearchParams(body),
      headers: { "content-type": "application/x-www-form-urlencoded", ...h } });
  it("signed out: the ordinary 404; signed in, /dashboard/panel goes to the one page's controls", async () => {
    const [d, n] = await Promise.all([get("/dashboard/panel"), get("/no-such-page-at-all")]);
    expect(d.status).toBe(404); expect(strip(await d.text())).toBe(strip(await n.text()));
    const t = now();
    const r = await get("/dashboard/panel", await sess(t - 60, t - 30));
    expect([307, 308]).toContain(r.status); expect(r.headers.get("location")).toMatch(/\/dashboard#controls$/);
  });
  it("shows every account by every sleeve; live toggles only where a template exists; no size field", async () => {
    const t = now();
    const r = await get("/dashboard", await sess(t - 60, t - 30));
    expect(r.status).toBe(200);
    const html = (await r.text()).replace(/<!-- -->/g, "");
    for (const a of ["B_short", "A_long", "A1", "A3"]) expect(html).toMatch(new RegExp(`<th scope="col"[^>]*><span class="qd-name">${a}</span></th>`));
    expect(html).toContain("Weekly fly"); expect(html).toContain("Source account");
    expect(html).toContain('aria-label="Turn hand copy on for A3"');
    expect(html).toMatch(/aria-label="A1 weekly fly, on" disabled=""/);
    const inputs = html.match(/<input[^>]*>/g) || [];
    expect(inputs.every((i) => /type="hidden"/.test(i) && /name="(account|sleeve|on)"/.test(i))).toBe(true);
    expect(r.headers.get("cache-control")).toContain("no-store");
    for (const s of SECRETS) expect(html).not.toContain(s);
  });
  it("a switch needs the session, this site's origin and a switchable sleeve; else the ordinary 404", async () => {
    const t = now(), c = await sess(t - 60, t - 30), ok = { account: "A3", sleeve: "hand_copy", on: "on" };
    expect((await post("/api/panel/switch", ok, { origin: BASE })).status).toBe(404);
    expect((await post("/api/panel/switch", ok, { cookie: c, origin: "https://evil.example" })).status).toBe(404);
    expect((await post("/api/panel/switch", { ...ok, sleeve: "weekly_fly" }, { cookie: c, origin: BASE })).status).toBe(404);
    expect((await post("/api/panel/switch", { ...ok, account: "A9" }, { cookie: c, origin: BASE })).status).toBe(404);
    expect((await post("/api/panel/switch", { ...ok, on: "maybe" }, { cookie: c, origin: BASE })).status).toBe(404);
  });
  it("a valid switch starts a fresh Google sign-in whose nonce signs exactly this switch", async () => {
    const t = now();
    const r = await post("/api/panel/switch", { account: "A3", sleeve: "hand_copy", on: "on" },
      { cookie: await sess(t - 60, t - 30), origin: BASE, "x-forwarded-for": "192.0.2.10" });
    expect(r.status).toBe(303);
    const loc = new URL(r.headers.get("location") || "");
    expect(loc.origin).toBe("https://accounts.google.com");
    const setc = r.headers.get("set-cookie") || "";
    expect(setc).toMatch(/__Host-qd_switch=/); expect(setc).toMatch(/HttpOnly/i); expect(setc).toMatch(/SameSite=Lax/i);
    const p = await openPending(SECRET, setc.match(/__Host-qd_switch=([^;]+)/)![1], now());
    expect(p && { a: p.account, s: p.sleeve, on: p.on }).toEqual({ a: "A3", s: "hand_copy", on: true });
    expect(loc.searchParams.get("nonce")).toBe(await nonceFor(p!));
    expect(loc.searchParams.get("state")).toBe(p!.state);
    expect(loc.searchParams.get("redirect_uri")).toBe(`${BASE}/api/auth/callback`);
    expect(loc.toString()).not.toContain("hand_copy");                 // the switch rides only inside the nonce
    expect([...loc.searchParams.keys()].sort()).toEqual(["client_id", "code_challenge", "code_challenge_method", "nonce",
      "prompt", "redirect_uri", "response_type", "scope", "state"]);
  });
});

describe("waiting request and Cancel (PR-158)", () => {
  const post = (path: string, body: Record<string, string>, h: Record<string, string> = {}) =>
    fetch(BASE + path, { method: "POST", redirect: "manual", body: new URLSearchParams(body),
      headers: { "content-type": "application/x-www-form-urlencoded", ...h } });
  it("the banner names the switch, the Telegram reply and the expiry time, with Cancel", async () => {
    const t = now();
    const html = (await (await get("/dashboard", `${await sess(t - 60, t - 30)}; __Host-qd_lastreq=${WAIT_ID}`)).text()).replace(/<!-- -->/g, "");
    expect(html).toContain("A3 · Hand copy → Off");
    expect(html).toContain("yes K7Q2 A3 hand_copy off"); expect(html).toContain("expires at 12:41 UTC");
    expect(html).toContain("Cancel request"); expect(html).toMatch(new RegExp(`name="id" value="${WAIT_ID}"`));
    expect(html).toContain("Awaiting your yes"); expect(html).toMatch(/http-equiv="refresh"/i);
  });
  it("PR-160 go note 2 Part A: a request refused at the token check shows its reason, never 'undefined'", async () => {
    const t = now();
    const html = (await (await get("/dashboard", `${await sess(t - 60, t - 30)}; __Host-qd_lastreq=${REFUSED_ID}`)).text()).replace(/<!-- -->/g, "");
    expect(html).toContain("Last request: your switch, refused (token: not the allowed Google account)");
    const line = html.match(/<p class="qd-last m">([^<]*)<\/p>/)?.[1] ?? "";   // the rendered line only
    expect(line).toContain("refused (token: not the allowed Google account)"); expect(line).not.toContain("undefined");
    expect(html).not.toMatch(/http-equiv="refresh"/i);
  });
  it("Cancel needs the session, this origin and the browser's own request id; else the ordinary 404", async () => {
    const t = now(), s = await sess(t - 60, t - 30);
    const c = `${s}; __Host-qd_lastreq=${WAIT_ID}`;
    expect((await post("/api/panel/cancel", { id: WAIT_ID }, { cookie: `__Host-qd_lastreq=${WAIT_ID}`, origin: BASE })).status).toBe(404);
    expect((await post("/api/panel/cancel", { id: WAIT_ID }, { cookie: c, origin: "https://evil.example" })).status).toBe(404);
    expect((await post("/api/panel/cancel", { id: WAIT_ID }, { cookie: s, origin: BASE })).status).toBe(404);
    expect((await post("/api/panel/cancel", { id: "9d3c2b1a-0f1e-4d2c-8b3a-1c2d3e4f5a6b" }, { cookie: c, origin: BASE })).status).toBe(404);
    expect(puts.length).toBe(0);
  });
  it("a valid Cancel files a cancel object for the VM with the write-only key, then returns to the controls", async () => {
    const t = now();
    const r = await post("/api/panel/cancel", { id: WAIT_ID },
      { cookie: `${await sess(t - 60, t - 30)}; __Host-qd_lastreq=${WAIT_ID}`, origin: BASE, "x-forwarded-for": "192.0.2.44" });
    expect(r.status).toBe(303); expect(r.headers.get("location")).toBe(`${BASE}/dashboard#controls`);
    expect(puts.length).toBe(1);
    expect(puts[0].url).toMatch(/\/ops\/dashboard\/panel\/requests\/\d{8}T\d{6}Z_cancel-[0-9a-f-]{36}\.json$/);
    const b = JSON.parse(puts[0].body);
    expect(Object.keys(b).sort()).toEqual(["cancel", "id", "issued_at"]); expect(b.cancel).toBe(WAIT_ID);
    expect(puts[0].url).toContain(`_cancel-${b.id}.json`);
  });
});

describe("all on / all off (PR-160 go note 8)", () => {
  const post = (path: string, body: Record<string, string>, h: Record<string, string> = {}) =>
    fetch(BASE + path, { method: "POST", redirect: "manual", body: new URLSearchParams(body),
      headers: { "content-type": "application/x-www-form-urlencoded", ...h } });
  it("hidden and refused until the VM's grid advertises \"all\"", async () => {
    gridFeatures = ["cancel"];
    const t = now(), c = await sess(t - 60, t - 30);
    const html = await (await get("/dashboard", c)).text();
    expect(html).not.toContain("/api/panel/switch-all");
    expect((await post("/api/panel/switch-all", { scope: "A3", on: "on" },
      { cookie: c, origin: BASE, "x-forwarded-for": "192.0.2.31" })).status).toBe(404);
  });
  it("with \"all\": one control per account and one for every account, posting only scope and on", async () => {
    gridFeatures = ["cancel", "all"];
    const t = now();
    const html = (await (await get("/dashboard", await sess(t - 60, t - 30))).text()).replace(/<!-- -->/g, "");
    expect(html).toContain("All accounts");
    const scopes = [...html.matchAll(/name="scope" value="([^"]+)"/g)].map((m) => m[1]);
    expect(scopes).toContain("*"); expect(scopes).toContain("A3");
    const inputs = html.match(/<input[^>]*>/g) || [];
    expect(inputs.every((i) => /type="hidden"/.test(i) && /name="(account|sleeve|on|scope)"/.test(i))).toBe(true);
    const actions = [...html.matchAll(/<form[^>]*action="([^"]+)"/g)].map((m) => m[1]);
    expect(actions.every((a) => ["/api/auth/logout", "/api/panel/switch", "/api/panel/switch-all"].includes(a))).toBe(true);
    gridFeatures = ["cancel"];
  });
  it("needs the session, this origin, a known scope and on/off; else the ordinary 404", async () => {
    gridFeatures = ["cancel", "all"];
    const t = now(), c = await sess(t - 60, t - 30), ok = { scope: "A3", on: "on" };
    expect((await post("/api/panel/switch-all", ok, { origin: BASE })).status).toBe(404);
    expect((await post("/api/panel/switch-all", ok, { cookie: c, origin: "https://evil.example" })).status).toBe(404);
    expect((await post("/api/panel/switch-all", { ...ok, scope: "A9" }, { cookie: c, origin: BASE, "x-forwarded-for": "192.0.2.32" })).status).toBe(404);
    expect((await post("/api/panel/switch-all", { ...ok, on: "maybe" }, { cookie: c, origin: BASE, "x-forwarded-for": "192.0.2.33" })).status).toBe(404);
    gridFeatures = ["cancel"];
  });
  it("a valid press starts one Google sign-in whose nonce signs exactly the list and direction", async () => {
    gridFeatures = ["cancel", "all"];
    const t = now();
    const r = await post("/api/panel/switch-all", { scope: "*", on: "on" },
      { cookie: await sess(t - 60, t - 30), origin: BASE, "x-forwarded-for": "192.0.2.34" });
    gridFeatures = ["cancel"];
    expect(r.status).toBe(303);
    const loc = new URL(r.headers.get("location") || "");
    expect(loc.origin).toBe("https://accounts.google.com");
    const setc = r.headers.get("set-cookie") || "";
    const p = await openPending(SECRET, setc.match(/__Host-qd_switch=([^;]+)/)![1], now());
    const want = allItems({ ...(panelGrid as unknown as Grid), features: ["cancel", "all"] }, "*", true);
    expect(want.length).toBeGreaterThan(0);
    expect(p && { a: p.account, items: p.items, on: p.on }).toEqual({ a: "all", items: want, on: true });
    expect(loc.searchParams.get("nonce")).toBe(await nonceForAll({ ...p!, items: p!.items! }));
    expect(loc.toString()).not.toContain("hand_copy");
  });
});

describe("one Apply for a list, and the account names (PR-167)", () => {
  const post = (path: string, body: Record<string, string>, h: Record<string, string> = {}) =>
    fetch(BASE + path, { method: "POST", redirect: "manual", body: new URLSearchParams(body),
      headers: { "content-type": "application/x-www-form-urlencoded", ...h } });
  const LIST = "A3:hand_copy:on,A1:straddle:off";
  beforeAll(() => { gridFeatures = ["cancel", "all", "batch", "names"]; gridNames = { A3: "Test Name" }; });
  afterAll(() => { gridFeatures = ["cancel"]; gridNames = undefined; });

  it("a list starts one Google sign-in whose nonce signs exactly that list, and nothing is filed before it", async () => {
    const t = now(), before = puts.length;
    const r = await post("/api/panel/batch", { changes: LIST }, { cookie: await sess(t - 60, t - 30), origin: BASE, "x-forwarded-for": "192.0.2.61" });
    expect(r.status).toBe(303);
    const loc = new URL(r.headers.get("location") || "");
    expect(loc.origin).toBe("https://accounts.google.com");
    const p = await openPending(SECRET, (r.headers.get("set-cookie") || "").match(/__Host-qd_switch=([^;]+)/)![1], now());
    expect(p!.batch).toBe(LIST);
    expect(loc.searchParams.get("nonce")).toBe(await nonceForBatch({ ...p!, batch: p!.batch! }));
    expect(loc.toString()).not.toContain("hand_copy");
    expect(puts.length).toBe(before);
  });
  it("refuses a list without the session, from another site, with a switch not offered, or while the VM reads no lists", async () => {
    const t = now(), c = await sess(t - 60, t - 30), h = { cookie: c, origin: BASE, "x-forwarded-for": "192.0.2.62" };
    expect((await post("/api/panel/batch", { changes: LIST }, { origin: BASE })).status).toBe(404);
    expect((await post("/api/panel/batch", { changes: LIST }, { cookie: c, origin: "https://evil.example" })).status).toBe(404);
    const bad = await post("/api/panel/batch", { changes: LIST + ",A3:weekly_fly:on" }, h);
    expect(bad.status).toBe(409); expect(bad.headers.get("set-cookie") || "").not.toContain("__Host-qd_switch=");
    gridFeatures = ["cancel", "all"];
    expect((await post("/api/panel/batch", { changes: LIST }, h)).status).toBe(409);
    gridFeatures = ["cancel", "all", "batch", "names"];
  });
  it("shows the name with the code after it in brackets, on the switches and the table", async () => {
    const t = now();
    const html = (await (await get("/dashboard", await sess(t - 60, t - 30))).text()).replace(/<!-- -->/g, "");
    expect(html).toContain('<span class="qd-name">Test Name (A3)</span>');
    expect(html).not.toMatch(/>Test Name</); expect(html).toContain("for Test Name (A3)");
    expect(html).toContain('name="name_A3"'); expect(html).toContain("press Apply once");
  });
  it("names: only the changed ones are filed, by a signed-in session on this site; a bad one files nothing", async () => {
    const t = now(), c = await sess(t - 60, t - 30), h = { cookie: c, origin: BASE, "x-forwarded-for": "192.0.2.63" }, n = puts.length;
    expect((await post("/api/panel/names", { name_A3: "X" }, { origin: BASE })).status).toBe(404);
    expect((await post("/api/panel/names", { name_A3: "X" }, { cookie: c, origin: "https://evil.example" })).status).toBe(404);
    expect((await post("/api/panel/names", { name_A3: "<b>" }, h)).status).toBe(422);
    expect((await post("/api/panel/names", { name_A3: "Test Name", name_A1: "" }, h)).headers.get("location")).toBe(`${BASE}/dashboard#controls`);
    expect(puts.length).toBe(n);
    const r = await post("/api/panel/names", { name_A3: "Test Name", name_A1: "  Other   Name ", name_A9: "Nobody" }, h);
    expect(r.status).toBe(303); expect(r.headers.get("location")).toBe(`${BASE}/dashboard?names=sent#controls`);
    expect(puts.length).toBe(n + 1);
    const b = JSON.parse(puts.at(-1)!.body);
    expect(b.names).toEqual({ A1: "Other Name" }); expect(Object.keys(b).sort()).toEqual(["id", "issued_at", "names"]);
    expect(puts.at(-1)!.url).toMatch(/\/requests\/\d{8}T\d{6}Z_names-[0-9a-f-]{36}\.json$/);
    expect(logs).not.toContain("Other Name"); expect(logs).not.toContain("Test Name");
  });
});
