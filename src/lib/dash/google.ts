// Google sign-in (OpenID Connect, authorization code + PKCE + state + nonce), restricted to one Google account.
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

const AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

const b64url = (b: Uint8Array) => Buffer.from(b).toString("base64url");
export const random = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));

export async function pkceChallenge(verifier: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return b64url(new Uint8Array(d));
}

export function authUrl(o: { clientId: string; redirectUri: string; state: string; nonce: string; challenge: string; loginHint?: string }) {
  const u = new URL(AUTH);
  u.search = new URLSearchParams({
    client_id: o.clientId,
    redirect_uri: o.redirectUri,
    response_type: "code",
    scope: "openid email",
    state: o.state,
    nonce: o.nonce,
    code_challenge: o.challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return u.toString();
}

export async function exchange(o: { code: string; verifier: string; clientId: string; clientSecret: string; redirectUri: string }) {
  const r = await fetch(TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: o.code,
      code_verifier: o.verifier,
      client_id: o.clientId,
      client_secret: o.clientSecret,
      redirect_uri: o.redirectUri,
    }),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`token exchange HTTP ${r.status}`);
  const j = (await r.json()) as { id_token?: string };
  if (!j.id_token) throw new Error("no id_token");
  return j.id_token;
}

/** True only for the one allowed, Google-verified address, with the nonce of this sign-in. */
export async function allowed(
  idToken: string,
  o: { clientId: string; nonce: string; allowedEmail: string },
  keys: JWTVerifyGetKey = JWKS, // Google's published keys; a test passes its own
): Promise<boolean> {
  const { payload } = await jwtVerify(idToken, keys, {
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: o.clientId,
    algorithms: ["RS256"],
  });
  return (
    payload.nonce === o.nonce &&
    payload.email_verified === true &&
    typeof payload.email === "string" &&
    payload.email.toLowerCase() === o.allowedEmail
  );
}
