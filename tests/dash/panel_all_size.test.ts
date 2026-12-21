// PR-160 go note 11 item 4a: "all on 0.5x" carries its size from the press, through the sealed cookie and the sign-in
// nonce, into the request the callback files -- the VM's nonce_for_all (qworp_panel/request.py, live sha db3c14db; vectors
// computed there) must match, and the body must carry "size" (verify_all accepts the key; check_size applies it to the
// sized items). Before the fix the callback's "all" body dropped the size.
import { describe, expect, it } from "vitest";
import { allItems, allSizeable, nonceForAll, nonceOf, openPending, parseSize, requestBody, sealPending, type Grid } from "@/lib/dash/panel";

const ID = "3f2b6c1e-9a4d-4b7e-8c21-5d6e7f8a9b0c";
const AT = "2026-12-23T12:39:30Z";
const SECRET = Buffer.alloc(48, 7).toString("base64");
const VM_ALL_ON_HALF = "7f098827f7c4bf7e7cc590c86a8c551a8f7efbe6041e61df5c441a2a21944634"; // request.nonce_for_all, size 0.5
const VM_ALL_ON = "6e82128bf5d3141e60592cf78faa1de843dc57694fa3fff9e8877093a53accd2"; // the same request without a size

const grid = (features: string[]): Grid => ({
  at: "2026-12-23T12:39:00Z",
  accounts: [{ label: "A1", status: "open", founder: false }, { label: "A3", status: "open", founder: false }],
  sleeves: [{ key: "rsi", title: "RSI rule", switchable: true }, { key: "straddle", title: "Daily straddle", switchable: true }],
  cells: {
    A1: { rsi: { state: "dry", switchable: true, size: 1 }, straddle: { state: "on", switchable: true } },
    A3: { rsi: { state: "on", switchable: true, size: 1 }, straddle: { state: "off", switchable: true } },
  },
  features,
});

describe("all on 0.5x through sign-in", () => {
  it("round-trips the size: press -> sealed cookie -> nonce = VM -> filed body", async () => {
    const g = grid(["cancel", "all", "size"]);
    const items = allItems(g, "*", true);
    expect(items).toEqual([{ account: "A1", sleeve: "rsi" }, { account: "A3", sleeve: "straddle" }]);
    const size = parseSize("0.5");
    expect(size).toBe(0.5);
    expect(allSizeable(g, items)).toBe(true); // the route accepts a size for this list
    const p = { id: ID, account: "all", sleeve: "", items, on: true, issued_at: AT, state: "s", verifier: "v", size: size! };
    expect(await nonceForAll(p)).toBe(VM_ALL_ON_HALF); // the nonce the press asks Google to sign
    const back = await openPending(SECRET, await sealPending(SECRET, p, 1_800_000_000), 1_800_000_100);
    expect(back).toEqual(p); // the cookie keeps the size
    expect(await nonceOf(back!)).toBe(VM_ALL_ON_HALF); // the callback checks the token against the same nonce
    expect(requestBody(back!, "idt")).toEqual({ id: ID, items, on: true, issued_at: AT, id_token: "idt", size: 0.5 });
  });
  it("without a size the request is byte for byte the old one", async () => {
    const g = grid(["cancel", "all", "size"]);
    const items = allItems(g, "*", true);
    const p = { id: ID, account: "all", sleeve: "", items, on: true, issued_at: AT, state: "s", verifier: "v" };
    expect(await nonceOf(p)).toBe(VM_ALL_ON);
    expect(requestBody(p, "idt")).toEqual({ id: ID, items, on: true, issued_at: AT, id_token: "idt" });
  });
  it("a size only while the grid advertises size and a listed item is a sized cell", () => {
    const g = grid(["cancel", "all", "size"]);
    expect(allSizeable(grid(["cancel", "all"]), allItems(g, "*", true))).toBe(false);
    expect(allSizeable(g, [{ account: "A3", sleeve: "straddle" }])).toBe(false);
    expect(parseSize("2")).toBeUndefined();
  });
  it("one switch keeps its size and weekend", () => {
    const p = { id: ID, account: "A1", sleeve: "gold", on: true, issued_at: AT, state: "s", verifier: "v", size: 0.75, weekend: "2026-12-25" };
    expect(requestBody(p, "idt")).toEqual({ id: ID, account: "A1", sleeve: "gold", on: true, issued_at: AT, id_token: "idt",
      size: 0.75, weekend: "2026-12-25" });
  });
});
