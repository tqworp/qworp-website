// PR-160 go note 9 s1: gold armed per weekend. The nonce must equal the VM's (qworp_panel/request.py nonce_for with a
// weekend; vectors computed there); a request without a weekend keeps the old nonce byte for byte; a weekend may be named
// only while the grid advertises "weekend", on a per-weekend gold cell, as its coming weekend or the one after; the
// banner names the weekend the yes must carry.
import { describe, expect, it } from "vitest";
import { nonceFor, parseWeekend, weekendable, type Grid } from "@/lib/dash/panel";
import { waitingOf } from "@/lib/dash/view";

const ID = "3f2b6c1e-9a4d-4b7e-8c21-5d6e7f8a9b0c";
const R = { id: ID, account: "A3", sleeve: "gold", on: true, issued_at: "2026-12-23T12:39:30Z" };

describe("nonce with a weekend", () => {
  it("matches the VM byte for byte", async () => {
    expect(await nonceFor({ ...R, weekend: "2027-01-01" })).toBe("a9da192e0c9745bf401a03f71f561dbdd0060203194c6b1120fc2c7f19b96a56");
    expect(await nonceFor({ ...R, weekend: "2027-01-01", size: 0.5 }))
      .toBe("0df97f5e8a0eb730e0dac496d161d43b6d5448f54725c866a0c9d75ad8f1ff40");
    expect(await nonceFor({ ...R, on: false, weekend: "2026-12-25" }))
      .toBe("cd544ff43d54f713935363e934d552c907ac055daa8e08931200bf6ebf15ea43");
  });
  it("no weekend = the old nonce", async () => {
    expect(await nonceFor({ ...R, weekend: null })).toBe(await nonceFor(R));
  });
});

const grid = (features: string[], perWeekend = true): Grid => ({
  at: "2026-12-23T12:39:00Z",
  accounts: [{ label: "A3", status: "open", founder: false }],
  sleeves: [{ key: "gold", title: "Gold ladder", switchable: true }, { key: "rsi", title: "RSI rule", switchable: true }],
  cells: {
    A3: {
      gold: { state: "off", switchable: true, size: 1, ...(perWeekend ? { per_weekend: true,
        weekend: { friday: "2026-12-25", expiry_code: "261226", listed: false, armed: false },
        weekend_next: { friday: "2027-01-01", expiry_code: "020127", listed: false, armed: false } } : {}) },
      rsi: { state: "dry", switchable: true, per_weekend: true, weekend: { friday: "2026-12-25" } },
    },
  },
  features,
});

describe("weekendable", () => {
  it("only with the flag, only on a per-weekend gold cell, only its two weekends", () => {
    const g = grid(["cancel", "all", "size", "weekend"]);
    expect(weekendable(g, "A3", "gold", "2026-12-25")).toBe(true);
    expect(weekendable(g, "A3", "gold", "2027-01-01")).toBe(true);
    expect(weekendable(g, "A3", "gold", "2027-01-08")).toBe(false);
    expect(weekendable(g, "A3", "rsi", "2026-12-25")).toBe(false);
    expect(weekendable(g, "A9", "gold", "2026-12-25")).toBe(false);
    expect(weekendable(grid(["cancel", "all", "size"]), "A3", "gold", "2026-12-25")).toBe(false);
    expect(weekendable(grid(["weekend"], false), "A3", "gold", "2026-12-25")).toBe(false);
  });
  it("parses only a date", () => {
    expect(parseWeekend(null)).toBe(null);
    expect(parseWeekend("")).toBe(null);
    expect(parseWeekend("2027-01-01")).toBe("2027-01-01");
    expect(parseWeekend("1 Jan")).toBe(undefined);
    expect(parseWeekend("2027-01-01T00:00")).toBe(undefined);
  });
});

describe("banner", () => {
  it("carries the weekend the yes must name", () => {
    const w = waitingOf(ID, { id: ID, status: "waiting for the founder's Telegram yes", at: "2026-12-23T12:40:00Z", account: "A3",
      sleeve: "gold", on: true, code: "K7Q2", weekend: "2027-01-01", expires_at: "2026-12-23T12:50:00Z" });
    expect(w?.weekend).toBe("2027-01-01");
    expect(waitingOf(ID, { id: ID, status: "waiting for the founder's Telegram yes", at: "2026-12-23T12:40:00Z", account: "A3",
      sleeve: "gold", on: true, code: "K7Q2" })?.weekend).toBe(null);
  });
});
