// PR-167 item 4 and go note 1: every row and the total row add up to the account's own dollar result; nothing is dropped;
// an account without figures has no row; RSI always has its column. Synthetic numbers.
import { describe, expect, it } from "vitest";
import { accountTable, bothOf, UNMATCHED } from "@/lib/dash/view";
import type { Grid } from "@/lib/dash/cells";
import { fixture156 } from "./fixture";

type Snap = Parameters<typeof accountTable>[0];
const acc = (label: string, rows: [string, number][], more = {}) => { // gain = the rows' sum unless realised_pnl says otherwise
  const total = rows.reduce((t, r) => t + r[1], 0);
  return { ...fixture156.accounts[0], label, equity: 100, wallet_balance: 98, realised_pnl: total - 2,
    sleeves: { from: "2026-09-04T00:00:00+00:00", total, rows: rows.map(([name, net]) => ({ name, net, fees: 0, funding: 0, open_value: 0, fills: 1 })) }, ...more };
};
const snap = { ...fixture156, accounts: [
  acc("A_long", [["Hand trades", 10], ["Gold ladder", 5], ["Venue strategy: X", 1.5], ["PR-107", -0.5]], { realised_pnl: 20 }), // 22 made, 16 in sleeves
  acc("A1", [["Gold", 7], ["CORE copy", -3], ["PR-15", 2], ["Weekly fly", -1]]),
  acc("A5", [], { twr: null }),
] } as unknown as Snap;
const grid = { at: "", sleeves: [], cells: {}, accounts: ["A_long", "C_core", "A1", "A5"].map((label) => ({ label, status: "open", founder: false })) } as Grid;

describe("accounts table", () => {
  const t = accountTable(snap, grid);
  const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
  it("puts each sleeve under one column, the rest under Other, RSI always, and shows no other empty column", () => {
    expect(t.sleeves).toEqual(["Hand trades", "CORE", "Gold", "Weekly sale", "S-H / LIST", "RSI", "Other"]);
    expect(t.rows[0].by).toEqual({ "Hand trades": 10, Gold: 5, Other: 7 });
    expect(t.rows[0].other).toEqual([{ name: "Venue strategy: X", value: 1.5 }, { name: "PR-107", value: -0.5 }, { name: UNMATCHED, value: 6 }]);
    expect(t.rows[1].by).toEqual({ Gold: 7, CORE: -3, "S-H / LIST": 2, "Weekly sale": -1 });
    expect(t.rows[2].by).toEqual({}); expect(t.rows[2].ref).toBeNull(); expect(t.total.by.RSI).toBeUndefined();
  });
  it("an account with no figures has no row; one with equity and no trades keeps its row", () => {
    expect(t.rows.map((r) => r.label)).toEqual(["A_long", "A1", "A5"]);
  });
  it("adds up: a row's sleeves are its own total, the total row is the sum of the rows, and so is its Other list", () => {
    expect(t.rows[0].gain).toBe(22); expect(sum(t.rows[0].by)).toBeCloseTo(22, 6); expect(sum(t.rows[1].by)).toBeCloseTo(t.rows[1].gain!, 6);
    expect(t.total.gain).toBeCloseTo(27, 6); expect(sum(t.total.by)).toBeCloseTo(27, 6);
    expect(t.total.other.reduce((a, o) => a + o.value, 0)).toBeCloseTo(t.total.by.Other, 6);
    expect(t.total.equity).toBe(fixture156.total.equity);
  });
  it("gives a small strategy its own column from its first fill, before Other, and still adds up", () => {
    const u = accountTable({ ...snap, accounts: [acc("A1", [["Gold", 7], ["Small: Test rule", -2], ["PR-107", 1]]), acc("A3", [["Small: Another", 3]])] } as unknown as Snap, grid);
    expect(u.sleeves).toEqual(["Gold", "RSI", "Another", "Test rule", "Other"]); expect(u.rows[0].by).toEqual({ Gold: 7, "Test rule": -2, Other: 1 });
    expect(sum(u.total.by)).toBeCloseTo(u.total.gain!, 6);
  });
  it("shows the name first and the code after it in brackets, or the code alone", () => {
    expect(bothOf({ A1: "Test Name" }, "A1")).toBe("Test Name (A1)"); expect(bothOf({}, "A1")).toBe("A1");
  });
});
