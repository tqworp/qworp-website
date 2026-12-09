// PR-136 Part B integration test: a production build (`next build` first), started with fake settings and a mock
// bucket. Checks: signed-out and expired sessions get the site's ordinary 404 (no data, no names, no hint); a valid
// session gets the page, read server-side; nothing is cacheable or indexable; no setting reaches the browser; names
// appear in no URL, header or log; sign-in attempts are rate-limited.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import http from "node:http";
import { issue } from "@/lib/dash/session";
import { fixture, FAKE_NAME } from "./fixture";

const PORT = 3999, B2PORT = 3998, BASE = `http://127.0.0.1:${PORT}`;
const SECRET = Buffer.alloc(48, 3).toString("base64");
const ENV = {
  DASH_BASE_URL: BASE, DASH_GOOGLE_CLIENT_ID: "fake-client-id-123", DASH_GOOGLE_CLIENT_SECRET: "FAKE-GOOGLE-SECRET-xyz",
  DASH_ALLOWED_EMAIL: "founder@example.com", DASH_SESSION_SECRET: SECRET, DASH_B2_ENDPOINT: `http://127.0.0.1:${B2PORT}`,
  DASH_B2_REGION: "us-west-004", DASH_B2_BUCKET: "fake-bucket-name", DASH_B2_KEY_ID: "FAKEKEYID0001",
  DASH_B2_APP_KEY: "FAKE-B2-APP-KEY-secret",
};
const SECRETS = [ENV.DASH_GOOGLE_CLIENT_SECRET, SECRET, ENV.DASH_B2_KEY_ID, ENV.DASH_B2_APP_KEY, ENV.DASH_B2_BUCKET,
  ENV.DASH_B2_ENDPOINT, "founder@example.com"];
let srv: ChildProcess, b2: http.Server, logs = "";
const b2Requests: { url: string; auth: string }[] = [];
const now = () => Math.floor(Date.now() / 1000);

beforeAll(async () => {
  b2 = http.createServer((req, res) => {
    b2Requests.push({ url: req.url || "", auth: String(req.headers.authorization || "") });
    if (req.url === "/fake-bucket-name/ops/dashboard/snapshot.json" && String(req.headers.authorization).startsWith("AWS4-HMAC-SHA256")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ...fixture, generated_at: new Date().toISOString() }));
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
  it("an idle (31 min) or expired (8 h) session is the same 404", async () => {
    const t = now();
    expect((await get("/dashboard", await sess(t - 3600, t - 31 * 60))).status).toBe(404);
    expect((await get("/dashboard", await sess(t - 9 * 3600, t - 60))).status).toBe(404);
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
    expect(html).toContain(FAKE_NAME); expect(html).toContain("Accounts");
    expect(html).toContain("By sleeve, realised"); expect(html).toContain("Daily straddle");
    expect(html).toContain("Open, not in the total: Weekly fly");
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect(r.headers.get("x-robots-tag")).toContain("noindex");
    expect(html).toContain('name="robots" content="noindex');
    for (const s of SECRETS) expect(html).not.toContain(s);
    expect(b2Requests.at(-1)?.auth.startsWith("AWS4-HMAC-SHA256")).toBe(true);    // read server-side, signed
    const setc = r.headers.get("set-cookie") || "";
    expect(setc).toContain("__Host-qd_session="); expect(setc).toMatch(/HttpOnly/i); expect(setc).toMatch(/Secure/i);
    expect(setc).toMatch(/SameSite=Strict/i); expect(setc).not.toContain(FAKE_NAME);
  });
  it("has no order, arming or sizing control", async () => {
    const t = now();
    const html = await (await get("/dashboard", await sess(t - 60, t - 30))).text();
    expect(html.match(/<form/g)?.length).toBe(1);                                   // the sign-out form only
    expect(html).toMatch(/action="\/api\/auth\/logout"/);
    expect(html).not.toMatch(/<input|<select|<textarea/);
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
