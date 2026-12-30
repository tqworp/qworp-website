// PR-167: the grid's types and the pure helpers over them (no key, no bucket, no token), shared by the server routes and
// the page's own script. panel.ts re-exports all of it.
export type Cell = {
  state: string;
  switchable: boolean;
  size_rule?: string | null;
  last?: unknown;
  open?: { symbol: string; size: number }[] | null;
  note?: string | null;
  size?: number | null; // PR-160 go note 8 round 2: the multiplier the sleeve runs at now (sizeable cells only)
  // PR-160 go note 9 s1: gold armed per weekend -- the coming weekend (the cell's switch) and the one after it
  per_weekend?: boolean;
  weekend?: Weekend | null;
  weekend_next?: Weekend | null;
};
export type Weekend = { friday: string; expiry?: string | null; expiry_code?: string | null; listed?: boolean | null;
  armed?: boolean; record?: string | null; text?: string | null; margin_need_usd?: number | null;
  lots?: { atm_per_side?: number; rung_leg?: number; long_per_side?: number } | null };
export type Grid = {
  at: string;
  accounts: { label: string; status: string; founder: boolean; key_kinds?: string[] }[];
  sleeves: { key: string; title: string; switchable: boolean }[];
  cells: Record<string, Record<string, Cell>>;
  venue?: Record<string, { equity: number | null; unclaimed?: Record<string, unknown> }>;
  features?: string[]; // PR-158: "cancel" once the VM reads Cancel requests; PR-160 go note 8: "all" (one request, several switches);
  // round 2: "size" (the 0.25x-1x selector beside "on")
  sized?: string[];
  names?: Record<string, string>; // PR-167: the founder's display names; "names" in features = the VM reads a names request
  sizes?: Record<string, number[]>; // PR-164 go note 6 part 2: a sleeve with its own sizes (gold: up to 1.5x)
};
export type Result = { id: string; status: string; at: string; why?: string; account?: string; sleeve?: string; on?: boolean;
  code?: string; done?: string[]; live_at?: string; expires_at?: string; preflight?: { check: string; level: string; why: string }[];
  n?: number | null; items?: ListItem[]; batch?: boolean; not_run?: string[]; size?: number | null; weekend?: string | null };
export type Item = { account: string; sleeve: string };
/** One change of a list as the VM reports it (control.py pub): where it goes from and to, its check and what became of it. */
export type ListItem = Item & { on?: boolean; size?: number; weekend?: string; was?: string; to?: string; status?: "pass" | "refused" | "same";
  why?: string; fits?: number; worst?: number; line?: number; equity?: number; result?: string; error?: string; warnings?: string[] };
/** One switch (account + sleeve), or PR-160 go note 8's "all": items set, account "all", sleeve "". */
export type Pending = { id: string; account: string; sleeve: string; on: boolean; issued_at: string; state: string; verifier: string;
  items?: Item[]; size?: number; weekend?: string;
  batch?: string }; // PR-167: the list's exact text; account "list", sleeve ""

/** PR-160 go note 8 round 2: the panel's sizes (request.SIZES on the VM). */
export const SIZES = [0.25, 0.5, 0.75, 1] as const;
/** PR-164 go note 6 part 2 (founder 25 Dec): gold alone goes to 1.5x. The larger size shows, and is accepted, only while
 *  the VM's grid names it for gold (grid.sizes.gold), so an older VM is never asked for a size it refuses. */
const EXTRA_SIZES: Record<string, readonly number[]> = { gold: [1.5] };
export function sizesFor(g: Grid, sleeve: string): readonly number[] {
  const extra = (EXTRA_SIZES[sleeve] ?? []).filter((x) => g.sizes?.[sleeve]?.includes(x));
  return [...SIZES, ...extra];
}
/** Go note 9 s1: a gold cell's weekend may be named only while the grid advertises "weekend", on a per-weekend cell,
 *  and only as the cell's coming weekend or the one after it. */
export function weekendable(g: Grid, account: string, sleeve: string, friday: string): boolean {
  const c = g.cells[account]?.[sleeve];
  return !!g.features?.includes("weekend") && sleeve === "gold" && !!c?.per_weekend && askable(g, account, sleeve)
    && (c.weekend?.friday === friday || c.weekend_next?.friday === friday);
}

/** The form's weekend: null (none named), a YYYY-MM-DD date, or undefined (anything else: refused by the caller). */
export function parseWeekend(v: FormDataEntryValue | null): string | null | undefined {
  if (v == null || v === "") return null;
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined;
}

/** A size selector shows only while the grid advertises "size", on a cell that carries its current size. */
export function sizeable(g: Grid, account: string, sleeve: string): boolean {
  const c = g.cells[account]?.[sleeve];
  return !!g.features?.includes("size") && typeof c?.size === "number" && askable(g, account, sleeve);
}

/** The form's size: one of `allowed` (SIZES unless the sleeve has more), or null (no size asked). Anything else is
 *  refused by the caller. */
export function parseSize(v: FormDataEntryValue | null, allowed: readonly number[] = SIZES): number | null | undefined {
  if (v == null || v === "") return null;
  const n = Number(v);
  return allowed.includes(n) ? n : undefined;
}

/** Go note 11 item 4a: an "all on" may carry a size only while the grid advertises "size" and at least one of its items
 *  is a sized cell (the VM: check_size, "an all request's size applies to its sizeable items and needs at least one"). */
export function allSizeable(g: Grid, items: Item[]): boolean {
  return items.some((i) => sizeable(g, i.account, i.sleeve));
}

export const MAX_ITEMS = 60; // the VM refuses more (request.py MAX_ITEMS)
const ON_STATE = new Set(["on", "armed", "live", "halted"]);

/** PR-167 go note 2 item 7: the small strategies (keys sm01, sm02, ...) have a group of their own under the table. */
export const isSmall = (sleeve: string) => /^sm\d\d$/.test(sleeve);

/** PR-160 go note 8: the switches an "all on" / "all off" press names: every askable cell of the account (or of every
 *  open account for "*") whose state is not already the one asked. "On" from off or dry; "off" from on or halted.
 *  The VM checks each again, pre-flights them together and asks one Telegram yes. "All on" leaves the small strategies out:
 *  each is switched on by its own toggle. "All off" takes them in. */
export function allItems(g: Grid, scope: string, on: boolean): Item[] {
  const accts = g.accounts.filter((a) => a.status === "open" && (scope === "*" || a.label === scope));
  const out: Item[] = [];
  for (const a of accts)
    for (const s of g.sleeves) {
      const c = g.cells[a.label]?.[s.key];
      if (on && isSmall(s.key)) continue;
      if (!c || !c.switchable || !askable(g, a.label, s.key) || c.state === "not set up" || c.state === "unknown") continue;
      if (on ? !ON_STATE.has(c.state) : ON_STATE.has(c.state)) out.push({ account: a.label, sleeve: s.key });
    }
  return out;
}

/** Only a switchable sleeve of an open account in the current grid may be asked for; anything else is refused here
 *  too (the VM checks again). */
export function askable(g: Grid, account: string, sleeve: string): boolean {
  const a = g.accounts.find((x) => x.label === account);
  const s = g.sleeves.find((x) => x.key === sleeve);
  return !!a && a.status === "open" && !!s && s.switchable && !!g.cells[account]?.[sleeve];
}

// ------------------------------------------------------------------------- PR-167 Part 3: a list of changes, one Apply
/** One change of the list: a switch, with a size on a sized sleeve's "on" and the Friday on a gold weekend. */
export type Change = { account: string; sleeve: string; on: boolean; size?: number | null; weekend?: string | null };

/** The one exact text of a change; must equal batch.item_text on the VM ("A1:gold:on:x1.5:w2027-01-01"). */
export const changeText = (c: Change) =>
  `${c.account}:${c.sleeve}:${c.on ? "on" : "off"}${c.size == null ? "" : `:x${String(c.size)}`}${c.weekend ? `:w${c.weekend}` : ""}`;
export const listText = (cs: Change[]) => cs.map(changeText).join(",");
/** Which switch a change is about: at most one change of each in a list. */
export const changeKey = (c: { account: string; sleeve: string; weekend?: string | null }) => `${c.account}:${c.sleeve}:${c.weekend ?? ""}`;
export const batchable = (g: Grid) => !!g.features?.includes("batch");

/** The list the form carries: null unless every change is one the grid offers now, in its exact form (the VM checks all of
 *  it again). The sealed cookie that crosses the sign-in holds it, hence the length limit. */
export const MAX_LIST_CHARS = 2400;
export function parseChanges(g: Grid, text: string): Change[] | null {
  if (!batchable(g) || !text || text.length > MAX_LIST_CHARS) return null;
  const parts = text.split(","), out: Change[] = [], seen = new Set<string>(), gold = new Map<string, number>();
  if (parts.length > MAX_ITEMS) return null;
  for (const p of parts) {
    const m = /^([A-Za-z][A-Za-z0-9_]{0,15}):([a-z][a-z0-9_]{0,31}):(on|off)(?::x(\d+(?:\.\d+)?))?(?::w(\d{4}-\d{2}-\d{2}))?$/.exec(p);
    if (!m) return null;
    const c: Change = { account: m[1], sleeve: m[2], on: m[3] === "on", ...(m[4] ? { size: Number(m[4]) } : {}), ...(m[5] ? { weekend: m[5] } : {}) };
    if (changeText(c) !== p || seen.has(changeKey(c)) || !askable(g, c.account, c.sleeve)) return null;
    if (c.size != null && (!c.on || !sizeable(g, c.account, c.sleeve) || !sizesFor(g, c.sleeve).includes(c.size))) return null;
    if (c.weekend ? !weekendable(g, c.account, c.sleeve, c.weekend) : !!g.cells[c.account]?.[c.sleeve]?.per_weekend) return null;
    if (c.sleeve === "gold" && c.size != null) {
      if (gold.has(c.account) && gold.get(c.account) !== c.size) return null; // one gold size per account
      gold.set(c.account, c.size);
    }
    seen.add(changeKey(c));
    out.push(c);
  }
  return out;
}

/** "All on" / "All off" as changes for the list: a gold cell names its coming weekend. */
export function allChanges(g: Grid, scope: string, on: boolean, size: number | null): Change[] {
  return allItems(g, scope, on).map((i) => {
    const c = g.cells[i.account]?.[i.sleeve];
    return { ...i, on, ...(on && size != null && sizeable(g, i.account, i.sleeve) ? { size } : {}),
      ...(c?.per_weekend && c.weekend ? { weekend: c.weekend.friday } : {}) };
  });
}

// -------------------------------------------------------------------------------------- PR-167 item 3: display names
/** The founder's name for an account, or null. The code is always shown beside it. */
export const nameOf = (g: Grid | null | undefined, label: string): string | null => g?.names?.[label] || null;
export const both = (g: Grid | null | undefined, label: string) => (nameOf(g, label) ? `${nameOf(g, label)} (${label})` : label);
export const NAME_PATTERN = "[\\p{L}\\p{N}](?:[\\p{L}\\p{N}_ .&'()\\-]{0,22}[\\p{L}\\p{N}_.)])?"; // names.py NAME_RE
