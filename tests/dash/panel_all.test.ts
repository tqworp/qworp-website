// PR-160 go note 8: "all on / all off". The nonce must equal the VM's (qworp_panel/request.py nonce_for_all, vectors
// computed there); the list is every askable cell not already in the state asked; the sealed cookie carries the list;
// the banner's waiting state carries the count the Telegram yes needs.
import { describe, expect, it } from "vitest";
import { allItems, nonceForAll, nonceOf, openPending, sealPending, type Grid } from "@/lib/dash/panel";
import { waitingOf } from "@/lib/dash/view";

const ID = "3f2b6c1e-9a4d-4b7e-8c21-5d6e7f8a9b0c";
const ITEMS = [{ account: "A1", sleeve: "straddle" }, { account: "A3", sleeve: "hand_copy" }];
const R = { id: ID, items: ITEMS, on: false, issued_at: "2026-12-23T12:39:30Z" };

describe("nonceForAll", () => {
  it("matches the VM's nonce_for_all byte for byte", async () => {
    expect(await nonceForAll(R)).toBe("28acc336bdf366e387ac5b00e6846a74dd52b67c66f61537a0c2b7d77852ef5b");
    expect(await nonceForAll({ ...R, on: true })).toBe("e9cdb3ed63695716a8e26490b6b78d76ad4a8e89bc442adc7ff7600d4887b557");
  });
  it("order and membership are signed", async () => {
    const a = await nonceForAll(R);
    expect(await nonceForAll({ ...R, items: [...ITEMS].reverse() })).not.toBe(a);
    expect(await nonceForAll({ ...R, items: ITEMS.slice(0, 1) })).not.toBe(a);
  });
  it("nonceOf picks the all form only when items are present", async () => {
    const p = { ...R, account: "all", sleeve: "", state: "s", verifier: "v" };
    expect(await nonceOf(p)).toBe(await nonceForAll(R));
    const one = { id: ID, account: "A3", sleeve: "hand_copy", on: true, issued_at: R.issued_at, state: "s", verifier: "v" };
    expect(await nonceOf(one)).toBe("8f8600f6389500d052674ee6a5759546516b394990df164d0dae9f3947dcce69");
  });
});

describe("allItems", () => {
  const g: Grid = {
    at: "2026-12-23T12:39:00Z",
    accounts: [{ label: "A1", status: "open", founder: false }, { label: "A3", status: "open", founder: false },
      { label: "A9", status: "closed", founder: false }],
    sleeves: [{ key: "straddle", title: "Daily straddle", switchable: true }, { key: "hand_copy", title: "Hand copy", switchable: true },
      { key: "rsi", title: "RSI rule", switchable: true }, { key: "nfi", title: "NFI", switchable: false }],
    cells: {
      A1: { straddle: { state: "on", switchable: true }, hand_copy: { state: "off", switchable: true },
        rsi: { state: "not set up", switchable: true }, nfi: { state: "off", switchable: false } },
      A3: { straddle: { state: "off", switchable: true }, hand_copy: { state: "off", switchable: false },
        rsi: { state: "dry", switchable: true }, nfi: { state: "on", switchable: false } },
      A9: { straddle: { state: "off", switchable: true } },
    },
    features: ["cancel", "all"],
  };
  it("one account: the askable cells not already in that state", () => {
    expect(allItems(g, "A1", true)).toEqual([{ account: "A1", sleeve: "hand_copy" }]);
    expect(allItems(g, "A1", false)).toEqual([{ account: "A1", sleeve: "straddle" }]);
    expect(allItems(g, "A3", true)).toEqual([{ account: "A3", sleeve: "straddle" }, { account: "A3", sleeve: "rsi" }]);
  });
  it("all on leaves the small strategies out, all off takes them in", () => {
    const h: Grid = { ...g, sleeves: [...g.sleeves, { key: "sm01", title: "Test rule", switchable: true }, { key: "sm02", title: "Another", switchable: true }],
      cells: { ...g.cells, A1: { ...g.cells.A1, sm01: { state: "off", switchable: true }, sm02: { state: "on", switchable: true } } } };
    expect(allItems(h, "A1", true)).toEqual([{ account: "A1", sleeve: "hand_copy" }]);
    expect(allItems(h, "A1", false)).toEqual([{ account: "A1", sleeve: "straddle" }, { account: "A1", sleeve: "sm02" }]);
  });
  it("every open account for *, never a closed one, never a sleeve without a template", () => {
    expect(allItems(g, "*", true)).toEqual([{ account: "A1", sleeve: "hand_copy" }, { account: "A3", sleeve: "straddle" },
      { account: "A3", sleeve: "rsi" }]);
    expect(allItems(g, "A9", true)).toEqual([]);
  });
});

describe("the all request in the cookie and the banner", () => {
  it("the sealed cookie carries the list", async () => {
    const SECRET = Buffer.alloc(48, 5).toString("base64");
    const P = { id: ID, account: "all", sleeve: "", items: ITEMS, on: true, issued_at: R.issued_at, state: "s", verifier: "v" };
    expect(await openPending(SECRET, await sealPending(SECRET, P, 1_800_000_000), 1_800_000_100)).toEqual(P);
  });
  it("waiting carries the count the yes names", () => {
    const w = waitingOf(ID, { id: ID, status: "waiting for the founder's Telegram yes", at: "2026-12-23T12:39:35Z", account: "all",
      sleeve: "2 switches", on: false, n: 2, code: "493B", expires_at: "2026-12-23T12:49:35Z" });
    expect(w).toMatchObject({ kind: "yes", account: "all", n: 2, code: "493B" });
  });
});
