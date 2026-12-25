// PR-164 go note 6 part 2: gold's size picker goes to 1.5x, for gold only and only while the VM's grid names it; B_short's
// gold switch shows as soon as the grid marks the cell switchable. The nonce vector is the VM's (request.nonce_for).
import { describe, expect, it } from "vitest";
import { askable, nonceFor, parseSize, SIZES, sizeable, sizesFor, type Grid } from "@/lib/dash/panel";

const grid = (sizes?: Record<string, number[]>): Grid => ({
  at: "2026-12-25T06:00:00Z",
  accounts: [{ label: "B_short", status: "open", founder: true }],
  sleeves: [{ key: "gold", title: "Gold ladder", switchable: true }, { key: "rsi", title: "RSI rule", switchable: true }],
  cells: { B_short: { gold: { state: "off", switchable: true, size: 1 }, rsi: { state: "off", switchable: true, size: 1 } } },
  features: ["cancel", "all", "size", "weekend"],
  ...(sizes ? { sizes } : {}),
});
const NEW = grid({ gold: [0.25, 0.5, 0.75, 1, 1.5] });

describe("gold up to 1.5x", () => {
  it("shows 1.5 for gold only, and only when the grid names it", () => {
    expect(sizesFor(NEW, "gold")).toEqual([0.25, 0.5, 0.75, 1, 1.5]);
    expect(sizesFor(NEW, "rsi")).toEqual([...SIZES]);
    expect(sizesFor(grid(), "gold")).toEqual([...SIZES]);
    expect(sizesFor(grid({ rsi: [1.5], gold: [1.5, 2] }), "rsi")).toEqual([...SIZES]);
    expect(sizesFor(grid({ gold: [1.5, 2] }), "gold")).toEqual([...SIZES, 1.5]);
  });
  it("the route accepts 1.5 for gold and refuses it elsewhere", () => {
    expect(parseSize("1.5", sizesFor(NEW, "gold"))).toBe(1.5);
    expect(parseSize("1.5", sizesFor(NEW, "rsi"))).toBeUndefined();
    expect(parseSize("1.5")).toBeUndefined(); // "all on" keeps the four sizes
    expect(parseSize("2", sizesFor(NEW, "gold"))).toBeUndefined();
  });
  it("B_short's gold cell is askable and sized", () => {
    expect(askable(NEW, "B_short", "gold")).toBe(true);
    expect(sizeable(NEW, "B_short", "gold")).toBe(true);
  });
  it("signs 1.5 as the VM does", async () => {
    expect(await nonceFor({ id: "3f2b6c1e-9a4d-4b7e-8c21-5d6e7f8a9b0c", account: "B_short", sleeve: "gold", on: true,
      issued_at: "2026-12-25T06:00:00Z", size: 1.5, weekend: "2026-12-25" })).toBe("d519871e46744b779542df6b7a3f77a8cfa16963d44bfde69e92824d0060ae28");
  });
});
