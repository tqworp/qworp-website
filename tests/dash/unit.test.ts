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
