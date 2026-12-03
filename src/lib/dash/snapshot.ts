// The snapshot the trading side writes (PR-136 Part B: the website never reaches the VM). Read server-side from the
// private GCS bucket with a read-only service account (JWT bearer grant, scope devstorage.read_only).
import { SignJWT, importPKCS8 } from "jose";

export type Flow = { at: string; type: string; amount: number };
export type Strategy = { name: string; armed: boolean | null; positions: { symbol: string; size: number }[] };
export type Account = {
  label: string;
  name: string | null; // personal data: shown only behind the login
  equity: number | null;
  latest_flow: Flow | null;
  deposits: number;
  withdrawals: number;
  transfers_in: number;
  transfers_out: number;
  realised_pnl: number; // after fees, flows excluded
  income: Record<string, number>; // referral and fee credits, own line
  return_since_start: number | null; // time-weighted, flow-adjusted
  cagr: number | null; // only from 30 days
  days: number;
  margin_use: number | null;
  strategies: Strategy[];
};
export type Snapshot = { generated_at: string; accounts: Account[]; total: Omit<Account, "label" | "name" | "strategies" | "latest_flow" | "margin_use"> & { label: string } };

async function accessToken(keyB64: string): Promise<string> {
  const sa = JSON.parse(Buffer.from(keyB64, "base64").toString("utf8")) as { client_email: string; private_key: string; token_uri?: string };
  const now = Math.floor(Date.now() / 1000);
  const aud = sa.token_uri || "https://oauth2.googleapis.com/token";
  const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/devstorage.read_only" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(sa.client_email)
    .setAudience(aud)
    .setIssuedAt(now)
    .setExpirationTime(now + 600)
    .sign(await importPKCS8(sa.private_key, "RS256"));
  const r = await fetch(aud, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`GCS token HTTP ${r.status}`);
  return ((await r.json()) as { access_token: string }).access_token;
}

export async function readSnapshot(o: { bucket: string; object: string; readerKeyB64: string }): Promise<Snapshot> {
  const tok = await accessToken(o.readerKeyB64);
  const u = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(o.bucket)}/o/${encodeURIComponent(o.object)}?alt=media`;
  const r = await fetch(u, { headers: { authorization: `Bearer ${tok}` }, cache: "no-store" });
  if (!r.ok) throw new Error(`snapshot HTTP ${r.status}`);
  return (await r.json()) as Snapshot;
}
