// The snapshot the trading side writes (PR-136 Part B; the website never reaches the VM). Read server-side from the
// private B2 bucket with a read-only key limited to ops/dashboard/ (S3 API, SigV4). Never sent to the browser as-is:
// the page renders it on the server.
import { AwsClient } from "aws4fetch";
import { SNAPSHOT_KEY } from "./config";

export type Flow = { at: string; type: string; amount: number };
export type Position = { symbol: string; size: number };
export type Strategy = { name: string; armed: boolean | null; note: string; positions: Position[] };
// PR-147 go note 2: realised P&L by sleeve from the account's first QWORP trade (rows add up to the account's total).
export type SleeveRow = { name: string; realised: number; trades: number | null; won_pct: number | null };
export type SleeveOpen = { name: string; premium: number; pnl_now: number | null; at: string | null };
export type Sleeves = { rows: SleeveRow[]; total: number; open: SleeveOpen[] };
// PR-156 items 5/6: the PR-154 fill-and-tag pass (every row net of its own fees and funding, open lots at mark).
export type FillSleeveRow = { name: string; net: number; fees: number; funding: number; open_value: number; fills: number };
export type FillSleeves = { from: string; rows: FillSleeveRow[]; total: number; wallet_total: number; unknown_fills: number };
// PR-156 item 1: time-weighted return on the recorded equity, from its first reading on or after 4 Dec.
export type Twr = { from: string; value: number; readings: number };
export type Account = {
  label: string;
  name: string | null; // personal data: rendered only behind the login
  equity: number | null;
  wallet_balance: number | null;
  latest_flow: Flow | null;
  net_in?: number;
  moves?: number;
  deposits: number;
  withdrawals: number;
  transfers_in: number;
  transfers_out: number;
  realised_pnl: number;
  income: Record<string, number>;
  return_since_start: number | null;
  cagr: number | null;
  days: number;
  history_from: string | null;
  twr?: Twr | null;
  history_note: string | null;
  margin_use: number | null;
  ledger_updated_at: string | null;
  strategies: Strategy[];
  sleeves?: Sleeves | FillSleeves | null;
};
export type Total = {
  label: string;
  equity: number | null;
  net_in?: number;
  moves?: number;
  deposits: number;
  withdrawals: number;
  transfers_in: number;
  transfers_out: number;
  realised_pnl: number;
  income: Record<string, number>;
  return_since_start: number | null;
  cagr: number | null;
  days: number;
  history_from: string | null;
};
export type Snapshot = { schema: number; generated_at: string; notes: string[]; accounts: Account[]; total: Total };

export async function readSnapshot(o: {
  b2Endpoint: string;
  b2Region: string;
  b2Bucket: string;
  b2KeyId: string;
  b2AppKey: string;
}): Promise<Snapshot> {
  const aws = new AwsClient({ accessKeyId: o.b2KeyId, secretAccessKey: o.b2AppKey, service: "s3", region: o.b2Region });
  const url = `${o.b2Endpoint.replace(/\/$/, "")}/${encodeURIComponent(o.b2Bucket)}/${SNAPSHOT_KEY}`;
  const r = await aws.fetch(url, { method: "GET", cache: "no-store" } as RequestInit);
  if (!r.ok) throw new Error(`snapshot HTTP ${r.status}`);
  const s = (await r.json()) as Snapshot;
  if (s.schema !== 1 || !Array.isArray(s.accounts)) throw new Error("snapshot schema");
  return s;
}
