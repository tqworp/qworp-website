// PR-160 go note 8 round 2: the panel's 0.25x-1x size. The nonce must equal the VM's (qworp_panel/request.py nonce_for /
// nonce_for_all with a size; vectors computed there); a request without a size keeps the old nonce byte for byte; the
// selector shows only while the grid advertises "size", on a cell that carries its size; the banner names the size.
import { describe, expect, it } from "vitest";
import { nonceFor, nonceForAll, parseSize, sizeable, type Grid } from "@/lib/dash/panel";
import { waitingOf } from "@/lib/dash/view";

const ID = "3f2b6c1e-9a4d-4b7e-8c21-5d6e7f8a9b0c";
const R = { id: ID, account: "A3", sleeve: "rsi", on: true, issued_at: "2026-12-23T12:39:30Z" };

describe("nonce with a size", () => {
  it("matches the VM byte for byte", async () => {
    expect(await nonceFor(R)).toBe("a7f3d9ca28d0bb725364e8665b30e42df4e873ecce44d6ab7f02b57dd1337944");
    expect(await nonceFor({ ...R, size: 0.5 })).toBe("095b45628ed32267cbd53dce1c07391a78856f8b6d49b92a4f6207628f3464aa");
    expect(await nonceFor({ ...R, size: 1 })).toBe("1338f65333b76adb82956c082088028b87e4433e7e10d995514eff6a85ef47fe");
    expect(await nonceForAll({ id: ID, items: [{ account: "A1", sleeve: "rsi" }, { account: "A3", sleeve: "gold" }], on: true,
      issued_at: "2026-12-23T12:39:30Z", size: 0.25 })).toBe("a160cb5e48235a61449251c0357d500d7d1407715f5c7783a6498f003bc29f26");
  });
  it("no size = the old nonce", async () => {
    expect(await nonceFor({ ...R, size: null })).toBe(await nonceFor(R));
  });
});

const grid = (features: string[], size?: number): Grid => ({
  at: "2026-12-23T12:39:00Z",
  accounts: [{ label: "A3", status: "open", founder: false }],
  sleeves: [{ key: "rsi", title: "RSI rule", switchable: true }, { key: "straddle", title: "Daily straddle", switchable: true }],
  cells: { A3: { rsi: { state: "dry", switchable: true, ...(size != null ? { size } : {}) }, straddle: { state: "off", switchable: true } } },
  features,
});

describe("selector", () => {
  it("only with the flag, only on a sized cell", () => {
    expect(sizeable(grid(["cancel", "all", "size"], 1), "A3", "rsi")).toBe(true);
    expect(sizeable(grid(["cancel", "all"], 1), "A3", "rsi")).toBe(false);
    expect(sizeable(grid(["size"]), "A3", "rsi")).toBe(false);
    expect(sizeable(grid(["size"], 1), "A3", "straddle")).toBe(false);
    expect(sizeable(grid(["size"], 1), "A9", "rsi")).toBe(false);
  });
  it("parses only the four sizes", () => {
    expect(parseSize(null)).toBe(null);
    expect(parseSize("")).toBe(null);
    expect(parseSize("0.75")).toBe(0.75);
    expect(parseSize("1")).toBe(1);
    expect(parseSize("0.3")).toBe(undefined);
    expect(parseSize("2")).toBe(undefined);
    expect(parseSize("x")).toBe(undefined);
  });
});

describe("banner", () => {
  it("carries the size the yes must name", () => {
    const w = waitingOf(ID, { id: ID, status: "waiting for the founder's Telegram yes", at: "2026-12-23T12:40:00Z", account: "A3",
      sleeve: "rsi", on: true, code: "K7Q2", size: 0.5, expires_at: "2026-12-23T12:50:00Z" });
    expect(w?.size).toBe(0.5);
    expect(waitingOf(ID, { id: ID, status: "waiting for the founder's Telegram yes", at: "2026-12-23T12:40:00Z", account: "A3",
      sleeve: "rsi", on: true, code: "K7Q2" })?.size).toBe(null);
  });
});
