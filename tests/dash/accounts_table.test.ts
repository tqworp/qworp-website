// PR-167 item 4: every row and the total row add up to the snapshot's own sleeve totals; nothing is dropped. Synthetic numbers.
import { describe, expect, it } from "vitest";
import { accountTable } from "@/lib/dash/view";
import { fixture156 } from "./fixture";

type Snap = Parameters<typeof accountTable>[0];
const acc = (label: string, rows: [string, number][], more = {}) => ({ ...fixture156.accounts[0], label, equity: 100,
  sleeves: { from: "2026-09-04T00:00:00+00:00", total: rows.reduce((t, r) => t + r[1], 0), rows: rows.map(([name, net]) => ({ name, net, fees: 0, funding: 0, open_value: 0, fills: 1 })) }, ...more });
const snap = { ...fixture156, accounts: [
  acc("A_long", [["Hand trades", 10], ["Gold ladder", 5], ["Venue strategy: X", 1.5], ["PR-107", -0.5]]),
  acc("A1", [["Gold", 7], ["CORE copy", -3], ["PR-15", 2], ["Weekly fly", -1]]),
  acc("A5", [], { twr: null }),
] } as unknown as Snap;

describe("accounts table", () => {
  const t = accountTable(snap, null);
  it("puts each sleeve under one column, the rest under Other, and shows no empty column", () => {
    expect(t.sleeves).toEqual(["Hand trades", "CORE", "Gold", "Weekly sale", "S-H / LIST", "Other"]);
    expect(t.rows[0].by).toEqual({ "Hand trades": 10, Gold: 5, Other: 1 });
    expect(t.rows[0].other).toEqual(["Venue strategy: X +$1.50", "PR-107 \u2212$0.50"]);
    expect(t.rows[1].by).toEqual({ Gold: 7, CORE: -3, "S-H / LIST": 2, "Weekly sale": -1 });
    expect(t.rows[2].by).toEqual({}); expect(t.rows[2].ref).toBeNull();
  });
  it("adds up: across sleeves and accounts it is the snapshot's own total", () => {
    const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
    expect(sum(t.total.by)).toBeCloseTo(t.rows.reduce((a, r) => a + sum(r.by), 0), 6);
    expect(sum(t.total.by)).toBeCloseTo(21, 6);
    expect(t.total.equity).toBe(fixture156.total.equity);
  });
});
