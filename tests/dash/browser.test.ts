// PR-159 item 4-5: end to end in a real browser. The HTTP tests post to /api/panel/switch with an Origin header they
// set by hand, so they could not see what a browser sends: under the page's old "Referrer-Policy: no-referrer" Chrome
// sends "Origin: null" on the toggle's form POST and every toggle got the 404. This test signs in (session cookie),
// opens /dashboard in headless Chrome, presses a toggle, and must land on Google's sign-in with this switch's nonce.
// Google itself is never contacted: the browser's request to accounts.google.com is answered locally.
// Needs a production build (`next build`) and Chrome (CHROME_PATH, or the macOS default); skipped if Chrome is absent.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { issue } from "@/lib/dash/session";
import { fixture, panelGrid } from "./fixture";

const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const HAVE_CHROME = existsSync(CHROME);
const PORT = 3989, B2PORT = 3988, BASE = `http://localhost:${PORT}`;
const SECRET = Buffer.alloc(48, 7).toString("base64");
const ENV = {
  DASH_BASE_URL: BASE, DASH_GOOGLE_CLIENT_ID: "fake-client-id-e2e", DASH_GOOGLE_CLIENT_SECRET: "FAKE-GOOGLE-SECRET-e2e",
  DASH_ALLOWED_EMAIL: "founder@example.com", DASH_SESSION_SECRET: SECRET, DASH_B2_ENDPOINT: `http://127.0.0.1:${B2PORT}`,
  DASH_B2_REGION: "us-west-004", DASH_B2_BUCKET: "fake-bucket-name", DASH_B2_KEY_ID: "FAKEKEYID0002",
  DASH_B2_APP_KEY: "FAKE-B2-APP-KEY-e2e", DASH_PANEL_B2_KEY_ID: "FAKEPANELWRITE02", DASH_PANEL_B2_APP_KEY: "FAKE-PANEL-WRITE-e2e",
};
let gridAt = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");
let gridNow: object = panelGrid;
let srv: ChildProcess, b2: http.Server, chrome: ChildProcess, profile = "";
const seenOrigins: string[] = [];

// ---- a minimal Chrome DevTools Protocol client (Node's built-in WebSocket; no browser library dependency)
type Msg = { id?: number; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown>; error?: unknown; sessionId?: string };
class Cdp {
  private n = 0; private wait = new Map<number, (m: Msg) => void>(); private on: ((m: Msg) => void)[] = [];
  constructor(private ws: WebSocket) {
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as Msg;
      if (m.id && this.wait.has(m.id)) { this.wait.get(m.id)!(m); this.wait.delete(m.id); } else this.on.forEach((f) => f(m));
    };
  }
  static async open(url: string) {
    const ws = new WebSocket(url);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    return new Cdp(ws);
  }
  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> {
    const id = ++this.n;
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((ok, no) => this.wait.set(id, (m) => (m.error ? no(new Error(JSON.stringify(m.error))) : ok(m.result || {}))));
  }
  listen(f: (m: Msg) => void) { this.on.push(f); }
  close() { this.ws.close(); }
}

beforeAll(async () => {
  if (!HAVE_CHROME) return;
  b2 = http.createServer((req, res) => {
    const auth = String(req.headers.authorization || "");
    if (req.url === "/fake-bucket-name/ops/dashboard/snapshot.json" && auth.startsWith("AWS4-HMAC-SHA256")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ...fixture, generated_at: new Date().toISOString() }));
    } else if (req.url === "/fake-bucket-name/ops/dashboard/panel/grid.json" && auth.startsWith("AWS4-HMAC-SHA256")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ...gridNow, at: gridAt() }));
    } else { res.writeHead(404); res.end(); }
  }).listen(B2PORT);
  srv = spawn("npx", ["next", "start", "-p", String(PORT), "-H", "127.0.0.1"], { env: { ...process.env, ...ENV } });
  for (let i = 0; i < 120; i++) {
    try { await fetch(`http://127.0.0.1:${PORT}/`); break; } catch { await new Promise((r) => setTimeout(r, 500)); }
  }
  profile = mkdtempSync(path.join(tmpdir(), "qd-e2e-"));
  chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"]);
});
afterAll(async () => {
  if (chrome && chrome.exitCode == null) await new Promise((r) => { chrome.once("exit", r); chrome.kill(); });
  srv?.kill(); b2?.close();
  if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

async function browser(): Promise<Cdp> {
  let err = "";
  const url = await new Promise<string>((ok, no) => {
    const t = setTimeout(() => no(new Error("Chrome gave no DevTools URL: " + err.slice(0, 300))), 20_000);
    chrome.stderr!.on("data", (d) => {
      err += d; const m = err.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) { clearTimeout(t); ok(m[1]); }
    });
  });
  return Cdp.open(url);
}

async function page(cdp: Cdp) {
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const s = String(sessionId);
  const call = (m: string, p: Record<string, unknown> = {}) => cdp.send(m, p, s);
  const evalJs = async (expr: string) =>
    ((await call("Runtime.evaluate", { expression: expr, returnByValue: true })).result as { value: unknown }).value;
  return { s, call, evalJs };
}

const signedIn = async (call: (m: string, p?: Record<string, unknown>) => Promise<unknown>) => {
  const t = Math.floor(Date.now() / 1000);
  await call("Network.enable");
  await call("Network.setCookie", { name: "__Host-qd_session", value: await issue(SECRET, t - 60, t - 30), url: BASE + "/",
    path: "/", secure: true, httpOnly: true, sameSite: "Lax" });
};

async function until<T>(f: () => Promise<T>, ok: (v: T) => boolean, ms = 20_000): Promise<T> {
  const end = Date.now() + ms; let v = await f();
  while (!ok(v) && Date.now() < end) { await new Promise((r) => setTimeout(r, 200)); v = await f(); }
  return v;
}

describe.skipIf(!HAVE_CHROME)("in a real browser (headless Chrome)", () => {
  let cdp: Cdp;
  beforeAll(async () => { cdp = await browser(); });
  afterAll(() => cdp?.close());

  it("signed in, pressing a toggle reaches the Google sign-in step for exactly that switch", async () => {
    const { s, call, evalJs } = await page(cdp);
    // Answer accounts.google.com locally and note the Origin the browser sent on the switch POST.
    await call("Fetch.enable", { patterns: [{ urlPattern: "https://accounts.google.com/*" }, { urlPattern: `${BASE}/api/panel/switch*` }] });
    cdp.listen((m) => {
      if (m.sessionId !== s || m.method !== "Fetch.requestPaused") return;
      const p = m.params as { requestId: string; request: { url: string; headers: Record<string, string> } };
      if (p.request.url.startsWith("https://accounts.google.com/")) {
        const body = Buffer.from("<title>google-stub</title><p>GOOGLE SIGN-IN STUB</p>").toString("base64");
        void call("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: 200,
          responseHeaders: [{ name: "content-type", value: "text/html" }], body });
      } else {
        seenOrigins.push(p.request.headers.Origin ?? p.request.headers.origin ?? "(none)");
        void call("Fetch.continueRequest", { requestId: p.requestId });
      }
    });
    await signedIn(call);
    await call("Page.enable");
    await call("Page.navigate", { url: `${BASE}/dashboard` });
    const ready = await until(() => evalJs(`!!document.querySelector('button[aria-label="Turn hand copy on for A3"]')`), (v) => v === true);
    expect(ready).toBe(true);
    await evalJs(`document.querySelector('button[aria-label="Turn hand copy on for A3"]').click(); true`);
    const href = String(await until(() => evalJs("location.href"), (v) => String(v).startsWith("https://accounts.google.com/")));
    expect(seenOrigins).toEqual([BASE]);                       // the browser's own Origin, not "null"
    expect(href.startsWith("https://accounts.google.com/")).toBe(true);
    const u = new URL(href);
    expect(u.searchParams.get("client_id")).toBe(ENV.DASH_GOOGLE_CLIENT_ID);
    expect(u.searchParams.get("redirect_uri")).toBe(`${BASE}/api/auth/callback`);
    expect(u.searchParams.get("nonce")).toMatch(/^[0-9a-f]{64}$/);
    expect(await evalJs("document.body.innerText")).toContain("GOOGLE SIGN-IN STUB");
  });

  it("the dashboard does not send no-referrer (which makes a browser's form POST carry Origin: null)", async () => {
    const t = Math.floor(Date.now() / 1000);
    const r = await fetch(`http://127.0.0.1:${PORT}/dashboard`, { headers: { cookie: `__Host-qd_session=${await issue(SECRET, t - 60, t - 30)}` } });
    expect(r.status).toBe(200);
    expect(r.headers.get("referrer-policy")).toBe("same-origin");
  });

  it("PR-167 item 1: with seven accounts the last one's switches are inside the table's box at 1280 px (A5 was cut off)", async () => {
    const seven = ["A_long", "B_short", "C_core", "A1", "A3", "A4", "A5"];
    gridNow = { ...panelGrid, features: ["cancel", "all", "size", "weekend"],
      accounts: seven.map((label) => ({ label, status: "open", founder: !/^A\d/.test(label) })),
      cells: Object.fromEntries(seven.map((l) => [l, { ...panelGrid.cells.A3, core_mirror: { state: "off", switchable: true, size: 1 } }])) };
    try {
      const { call, evalJs } = await page(cdp);
      await signedIn(call);
      await call("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
      await call("Page.navigate", { url: `${BASE}/dashboard` });
      await until(() => evalJs(`document.querySelectorAll('.t thead th').length`), (v) => v === 8);
      const m = await evalJs(`(() => { const b = document.querySelector('.qd-tablebox').getBoundingClientRect();
        const t = [...document.querySelectorAll('.t tbody td:last-child button.tg')].map((x) => x.getBoundingClientRect());
        return { box: b.right, n: t.length, right: Math.max(...t.map((x) => x.right)) }; })()`) as { box: number; n: number; right: number };
      expect(m.n).toBeGreaterThan(0);
      expect(m.right).toBeLessThanOrEqual(m.box);
    } finally { gridNow = panelGrid; }
  });

  it("PR-167 Part 3: toggles build a pending list without leaving the page; one Apply reaches the sign-in for the whole list", async () => {
    gridNow = { ...panelGrid, features: ["cancel", "all", "size", "weekend", "batch", "names"], names: { A3: "Test Name" } };
    try {
      const { s, call, evalJs } = await page(cdp);
      const bodies: string[] = [];
      await call("Fetch.enable", { patterns: [{ urlPattern: "https://accounts.google.com/*" }, { urlPattern: `${BASE}/api/panel/*` }] });
      cdp.listen((m) => {
        if (m.sessionId !== s || m.method !== "Fetch.requestPaused") return;
        const p = m.params as { requestId: string; request: { url: string; postData?: string } };
        if (p.request.url.startsWith("https://accounts.google.com/"))
          void call("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: 200, body: Buffer.from("<title>google-stub</title>").toString("base64") });
        else { bodies.push(`${new URL(p.request.url).pathname}?${p.request.postData}`); void call("Fetch.continueRequest", { requestId: p.requestId }); }
      });
      await signedIn(call);
      await call("Page.navigate", { url: `${BASE}/dashboard` });
      const press = (l: string) => evalJs(`document.querySelector('button[aria-label="${l}"]').click(); true`);
      await until(() => evalJs(`document.readyState === "complete" && !!document.querySelector('button[aria-label="Turn hand copy on for Test Name (A3)"]')`), (v) => v === true);
      await new Promise((r) => setTimeout(r, 800)); // the page's own script is attached
      const text = () => evalJs(`document.querySelector('.qd-pend')?.innerText ?? ""`);
      await press("Turn hand copy on for Test Name (A3)"); await press("Turn daily straddle off for A1"); await press("Turn core mirror off for A1");
      expect(await until(text, (v) => String(v).includes("3 pending"))).toContain("Test Name (A3)");
      await press("Turn core mirror off for A1"); // pressed again: taken back
      const two = String(await until(text, (v) => String(v).includes("2 pending")));
      expect(two).toContain("Apply 2 changes"); expect(two).not.toContain("CORE mirror");
      expect(bodies).toEqual([]); // nothing sent yet
      await evalJs(`document.querySelector('.qd-apply').click(); true`);
      const href = String(await until(() => evalJs("location.href"), (v) => String(v).startsWith("https://accounts.google.com/")));
      expect(new URL(href).searchParams.get("nonce")).toMatch(/^[0-9a-f]{64}$/);
      expect(bodies.map(decodeURIComponent)).toEqual(["/api/panel/batch?changes=A3:hand_copy:on,A1:straddle:off"]);
      // back without a request filed: the list is still there; "Only this one" sends one switch the old way
      await call("Page.navigate", { url: `${BASE}/dashboard` });
      await until(text, (v) => String(v).includes("2 pending"));
      await evalJs(`document.querySelector('.qd-pend li form button').click(); true`);
      await until(() => evalJs("location.href"), (v) => String(v).startsWith("https://accounts.google.com/"));
      expect(bodies.at(-1)).toBe("/api/panel/switch?account=A3&sleeve=hand_copy&on=on");
    } finally { gridNow = panelGrid; }
  });

  it("with the VM's grid stale, the toggles render disabled with the reason, so a press cannot post", async () => {
    gridAt = () => new Date(Date.now() - 20 * 60_000).toISOString().replace(/\.\d+Z$/, "Z");
    try {
      const { call, evalJs } = await page(cdp);
      await signedIn(call);
      await call("Page.navigate", { url: `${BASE}/dashboard` });
      const n = await until(() => evalJs(`document.querySelectorAll('button.tg').length`), (v) => Number(v) > 0);
      expect(Number(n)).toBeGreaterThan(0);
      expect(await evalJs(`[...document.querySelectorAll('button.tg')].every((b) => b.disabled)`)).toBe(true);
      expect(await evalJs(`document.querySelectorAll('form[action="/api/panel/switch"]').length`)).toBe(0);
      expect(String(await evalJs("document.body.innerText"))).toContain("Switches are off until the VM reports again");
    } finally {
      gridAt = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");
    }
  });
});
