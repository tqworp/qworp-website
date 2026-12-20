// PR-136 Part B unit tests: session timeouts, the one allowed Google account, the sign-in rate limit.
import { describe, expect, it } from "vitest";
import { SignJWT, exportJWK, generateKeyPair, createLocalJWKSet } from "jose";
import { issue, verify } from "@/lib/dash/session";
import { allowed } from "@/lib/dash/google";
import { allow } from "@/lib/dash/ratelimit";

const SECRET = Buffer.alloc(48, 7).toString("base64");
const T = 1_800_000_000;

describe("session", () => {
  it("is valid while used", async () => {
    expect(await verify(SECRET, await issue(SECRET, T, T + 600), T + 1200)).not.toBeNull();
  });
  it("PR-158 go note 1: lasts 24 hours from sign-in with no idle cut", async () => {
    expect(await verify(SECRET, await issue(SECRET, T, T), T + 24 * 3600 - 60)).not.toBeNull();   // unused for ~24 h
    expect(await verify(SECRET, await issue(SECRET, T, T), T + 30 * 60 + 1)).not.toBeNull();     // the old 30-min cut is gone
  });
  it("ends 24 hours after sign-in even when used", async () => {
    expect(await verify(SECRET, await issue(SECRET, T, T + 24 * 3600 - 60), T + 24 * 3600 + 1)).toBeNull();
  });
  it("refuses a tampered or foreign token", async () => {
    const tok = await issue(SECRET, T, T);
    expect(await verify(SECRET, tok.slice(0, -2) + "xx", T + 1)).toBeNull();
    expect(await verify(Buffer.alloc(48, 9).toString("base64"), tok, T + 1)).toBeNull();
    expect(await verify(SECRET, undefined, T)).toBeNull();
  });
  it("holds no name or email", async () => {
    const body = JSON.parse(Buffer.from((await issue(SECRET, T, T)).split(".")[1], "base64url").toString());
    expect(Object.keys(body).sort()).toEqual(["aud", "exp", "iat", "last"]);
  });
});

describe("Google sign-in: only the founder's account", async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" }] });
  const tok = (claims: Record<string, unknown>, aud = "client-1") =>
    new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuer("https://accounts.google.com")
      .setAudience(aud).setIssuedAt().setExpirationTime("5m").sign(privateKey);
  const o = { clientId: "client-1", nonce: "n1", allowedEmail: "founder@example.com" };
  it("lets the founder in", async () => {
    expect(await allowed(await tok({ email: "Founder@Example.com", email_verified: true, nonce: "n1" }), o, jwks)).toBe(true);
  });
  it("refuses any other Google account", async () => {
    expect(await allowed(await tok({ email: "someone@gmail.com", email_verified: true, nonce: "n1" }), o, jwks)).toBe(false);
  });
  it("refuses an unverified address, a replayed nonce, another app's token", async () => {
    expect(await allowed(await tok({ email: "founder@example.com", email_verified: false, nonce: "n1" }), o, jwks)).toBe(false);
    expect(await allowed(await tok({ email: "founder@example.com", email_verified: true, nonce: "old" }), o, jwks)).toBe(false);
    await expect(allowed(await tok({ email: "founder@example.com", email_verified: true, nonce: "n1" }, "other"), o, jwks)).rejects.toThrow();
  });
});

describe("sign-in rate limit", () => {
  it("allows 5 per 15 minutes per IP", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < 5; i++) expect(allow("203.0.113.9", t0 + i)).toBe(true);
    expect(allow("203.0.113.9", t0 + 10)).toBe(false);
    expect(allow("198.51.100.1", t0 + 10)).toBe(true);
    expect(allow("203.0.113.9", t0 + 15 * 60 * 1000 + 5)).toBe(true);
  });
});

describe("PR-159 go note 4: the callback logs its own error text only", () => {
  it("allow-list: own fixed texts pass, anything else is reduced to the error's name", async () => {
    const src = (await import("node:fs")).readFileSync("src/app/api/auth/callback/route.ts", "utf8");
    const m = src.match(/const OWN = (\/.*\/);/);
    expect(m).not.toBeNull();
    const OWN = eval(m![1]) as RegExp;
    for (const ok of ["token exchange HTTP 400", "panel request HTTP 403", "no id_token", "dashboard not configured: DASH_PANEL_B2_KEY_ID missing"])
      expect(OWN.test(ok)).toBe(true);
    for (const no of ["token exchange HTTP 400 secret=abc", "founder@example.com", "panel request HTTP 403 key ABC", ""])
      expect(OWN.test(no)).toBe(false);
  });
});

describe("PR-159 go note 5 item 3: panel B2 writes carry Content-Length", () => {
  // Next.js's fetch rebuilds a Request input from its body stream, which goes out chunked with no length, and B2
  // refuses that (HTTP 411). The writes must hand fetch a URL and a plain string body.
  const O = { b2Endpoint: "https://s3.example.test", b2Region: "us-east-005", b2Bucket: "b", b2KeyId: "r", b2AppKey: "r",
    writeKeyId: "w", writeAppKey: "w" };
  const capture = async (run: () => Promise<unknown>) => {
    const calls: { input: unknown; init?: RequestInit }[] = [];
    const og = globalThis.fetch;
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => { calls.push({ input, init }); return new Response("ok"); }) as typeof fetch;
    try { await run(); } finally { globalThis.fetch = og; }
    return calls;
  };
  it("putRequest and putCancel send a string body, not a Request", async () => {
    const { putRequest, putCancel } = await import("@/lib/dash/panel");
    const id = "0b0c8a36-1d2e-4f3a-9b4c-5d6e7f8a9b0c";
    const calls = await capture(async () => {
      await putRequest(O, { id, issued_at: "2026-12-20T06:15:29Z" });
      await putCancel(O, id, "2026-12-20T06:15:29Z");
    });
    expect(calls).toHaveLength(2);
    for (const c of calls) {
      expect(c.input instanceof Request).toBe(false);
      expect(typeof c.init?.body).toBe("string");
      expect(c.init?.method).toBe("PUT");
      expect(new Headers(c.init?.headers).get("authorization")).toMatch(/^AWS4-HMAC-SHA256 /);
    }
    expect(String(calls[0].input)).toContain(`/b/ops/dashboard/panel/requests/20261220T061529Z_${id}.json`);
  });
});
