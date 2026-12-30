// PR-158 item 4: the one dashboard page (design "Vyuh dashboard redesign"). Pure helpers, no I/O: what each grid cell
// shows, the stat tiles, the pending-request banner. Accounts and sleeves come only from the VM's grid and snapshot,
// so a new key (a new account) is a new column and a new card with no code change.
import type { Cell, Grid, ListItem, Result } from "./cells";
import type { Account, FillSleeves, Sleeves, Snapshot } from "./snapshot";

export const ASK_TTL_S = 600; // the VM's wait for the Telegram yes (control.py ASK_TTL_S)
const ON_STATES = new Set(["on", "armed", "live"]);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const dayMonth = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
export const stamp = (iso: string) => `${dayMonth(iso)} ${iso.slice(0, 4)}, ${iso.slice(11, 16)} UTC`;
const MINUS = "−";
export const usd = (x: number | null | undefined, cents = true) =>
  x == null ? "—" : (x < 0 ? MINUS : "") + Math.abs(x).toLocaleString("en-US", { style: "currency", currency: "USD",
    minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
export const signedUsd = (x: number) => (x > 0 ? "+" : "") + usd(x);
export const signedPct = (x: number) => (x > 0 ? "+" : x < 0 ? MINUS : "") + `${Math.abs(x * 100).toFixed(1)}%`;
export const tone = (x: number | null | undefined) => (x == null || x === 0 ? "" : x > 0 ? "pos" : "neg");

// What a sleeve does, under its name (known sleeves only; a new sleeve shows its title alone).
export const SLEEVE_SUB: Record<string, string> = {
  straddle: "Entry 17:12 UTC", hand_copy: "New trades only", core_mirror: "Adopters mirror B_short", core: "Runs on B_short",
  gold: "Friday entry, one weekend per arm", funding_carry: "Weekly, Monday 00:00 UTC", weekly_fly: "Saturday sale", nfi: "Fixed $1,000 slice",
  judge: "AI-selected structures",
};

export type Waiting = { id: string; account?: string; sleeve?: string; on?: boolean; kind: "filed" | "yes" | "guard" | "held";
  code?: string; expiresAt?: string; why?: string; n?: number | null; size?: number | null; // n: an "all" request's switch count (go note 8)
  batch?: boolean; items?: ListItem[]; // PR-167: a list of changes
  weekend?: string | null }; // go note 9 s1: the gold weekend the yes must name

/** The request in the founder's cookie that has not run yet: filed (no answer), waiting for the yes, or approved and
 *  waiting out a guard window. Anything else (applied, refused, expired, cancelled, no change, stopped) is done. */
export function waitingOf(lastId: string | null, last: Result | null): Waiting | null {
  if (!lastId) return null;
  if (!last) return { id: lastId, kind: "filed" };
  const base = { id: lastId, account: last.account, sleeve: last.sleeve, on: last.on, n: last.n, size: last.size ?? null,
    weekend: last.weekend ?? null, ...(last.batch ? { batch: true, items: last.items } : {}) };
  if (/^waiting for the founder/.test(last.status)) {
    const exp = last.expires_at
      ?? new Date(Date.parse(last.at) + ASK_TTL_S * 1000).toISOString().replace(/\.\d+Z$/, "Z");
    return { ...base, kind: "yes", code: last.code, expiresAt: exp };
  }
  if (/^held until/.test(last.status)) return { ...base, kind: "held", why: last.status };
  if (/^approved/.test(last.status)) return { ...base, kind: "guard", why: last.status };
  return null;
}

export type CellUi =
  | { kind: "text"; label: string }
  | { kind: "toggle"; on: boolean; wait: boolean; disabled: boolean; label: string; next: "on" | "off"; hint: string };

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const stateLabel = (s: string) => (ON_STATES.has(s) ? "On" : s === "off" ? "Off" : s === "dry" ? "Dry run" : cap(s));

/** One account x sleeve cell. Only a templated sleeve on a set-up account, with no other request waiting, is a live
 *  toggle; the rest show their state on a disabled toggle or in words. */
export function cellUi(sleeve: { key: string; switchable: boolean }, c: Cell | undefined, account: { label: string; founder: boolean },
  w: Waiting | null, blocked: string | null = null): CellUi {
  if (!c) return { kind: "text", label: "—" };
  const on = ON_STATES.has(c.state);
  const hint = [c.size_rule, c.note].filter(Boolean).join(" · ");
  if (w && w.account === account.label && w.sleeve === sleeve.key)
    return { kind: "toggle", on: !!w.on, wait: true, disabled: true, label: "Awaiting your yes", next: on ? "off" : "on", hint };
  if (c.state === "not set up") {
    if (sleeve.key === "hand_copy" && account.founder) return { kind: "text", label: "Source account" };
    if (/decision source/.test(c.note || "")) return { kind: "text", label: "Source account" };
    if (sleeve.switchable) return { kind: "text", label: "Not on this account" };
    return { kind: "toggle", on: false, wait: false, disabled: true, label: "Not yet switchable", next: "on", hint };
  }
  // PR-159 item 6: a toggle that cannot act is shown disabled, with the reason: no template, another request waiting,
  // or the VM's grid not current (blocked: the VM may not be reading requests, so a press would only wait).
  const can = sleeve.switchable && c.switchable;
  const live = can && !w && !blocked;
  const why = !can ? hint : w ? "Another request is waiting" : blocked ? blocked : hint;
  return { kind: "toggle", on, wait: false, disabled: !live, label: stateLabel(c.state), next: on ? "off" : "on", hint: why };
}

export function tiles(snap: Snapshot | null, grid: Grid | null, w: Waiting | null) {
  const accounts = grid ? grid.accounts.filter((a) => a.status === "open").length : snap?.accounts.length ?? 0;
  let on = 0;
  for (const cells of Object.values(grid?.cells ?? {})) for (const c of Object.values(cells)) if (ON_STATES.has(c.state)) on++;
  return { equity: snap?.total.equity ?? null, accounts, sleevesOn: on, waiting: w ? 1 : 0 };
}

export type CardRow = { name: string; value: number };
export type Card = { label: string; since: string | null; equity: number | null; ret: number | null;
  twr: { from: string; value: number } | null; rows: CardRow[] | null };

const rowsOf = (s: Sleeves | FillSleeves | null | undefined): CardRow[] | null => {
  if (!s || !s.rows.length) return null;
  return "from" in s ? s.rows.map((r) => ({ name: r.name, value: r.net })) : s.rows.map((r) => ({ name: r.name, value: r.realised }));
};

/** Account cards: every account in the grid (key store order), then any the snapshot has that the grid lacks. */
export function cards(snap: Snapshot | null, grid: Grid | null): Card[] {
  const by = new Map((snap?.accounts ?? []).map((a) => [a.label, a] as [string, Account]));
  const labels = [...(grid?.accounts ?? []).filter((a) => a.status === "open").map((a) => a.label)];
  for (const a of snap?.accounts ?? []) if (!labels.includes(a.label)) labels.push(a.label);
  return labels.map((label) => {
    const a = by.get(label);
    if (!a) return { label, since: null, equity: grid?.venue?.[label]?.equity ?? null, ret: null, twr: null, rows: null };
    return { label, since: a.history_from, equity: a.equity, ret: a.return_since_start,
      twr: a.twr ? { from: a.twr.from, value: a.twr.value } : null,
      rows: rowsOf(a.sleeves)?.filter((r) => Math.abs(r.value) >= 0.005) ?? null };
  });
}

// ---------------------------------------------------------------------- PR-167 item 4: one table in place of the cards
// Column, and the sleeve names of the results pass it adds up. A name in no column goes to "Other", so every row and the
// total row add up to the account's whole sleeve result.
const SLEEVE_COLS: [string, string[]][] = [
  ["Daily straddle", ["Daily straddle"]], ["Hand trades", ["Hand trades"]], ["Hand copy", ["Hand copy", "Hand mirror"]],
  ["CORE", ["CORE", "CORE copy", "CORE mirror"]], ["Gold", ["Gold", "Gold ladder", "Gold Friday"]], ["Weekly sale", ["Weekly fly"]],
  ["S-H / LIST", ["PR-15"]], ["LTF", ["SLEEVE_LTF"]], ["RSI", ["RSI", "RSI rule"]], ["NFI", ["NFI"]], ["Carry", ["PR-150 carry"]],
  ["Judge's run", ["PR-146 Judge"]], ["Fly unit", ["PR-148 fly"]], ["Pairs", ["PR-144"]],
];
export type TableRow = { label: string; equity: number | null; since: string | null; ret: number | null; ref: { from: string; value: number } | null;
  by: Record<string, number>; other: string[] };
export type AccountTable = { sleeves: string[]; rows: TableRow[]; total: TableRow };

export function accountTable(snap: Snapshot | null, grid: Grid | null): AccountTable {
  const rows = cards(snap, grid).map((c): TableRow => {
    const by: Record<string, number> = {}, other: string[] = [];
    for (const r of c.rows ?? []) {
      const col = SLEEVE_COLS.find(([, names]) => names.includes(r.name))?.[0] ?? "Other";
      by[col] = (by[col] ?? 0) + r.value;
      if (col === "Other") other.push(`${r.name} ${signedUsd(r.value)}`);
    }
    return { label: c.label, equity: c.equity, since: c.since, ret: c.ret, ref: c.twr, by, other };
  });
  const sleeves = [...SLEEVE_COLS.map(([c]) => c), "Other"].filter((c) => rows.some((r) => r.by[c] != null));
  const sum: Record<string, number> = {};
  for (const c of sleeves) sum[c] = rows.reduce((t, r) => t + (r.by[c] ?? 0), 0);
  return { sleeves, rows, total: { label: "All accounts", equity: snap?.total.equity ?? null, since: snap?.total.history_from ?? null,
    ret: snap?.total.return_since_start ?? null, ref: null, by: sum, other: [] } };
}
