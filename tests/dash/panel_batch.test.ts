// PR-167 Part 3: the list of changes. The nonce vector is the VM's own (batch.nonce_for).
import { describe, expect, it } from "vitest";
import { allChanges, both, changeText, listText, MAX_LIST_CHARS, NAME_PATTERN, nonceForBatch, nonceOf, openPending, parseChanges, requestBody, sealPending,
  type Change, type Grid } from "@/lib/dash/panel";
import { waitingOf } from "@/lib/dash/view";

const W = { friday: "2027-01-01", expiry_code: "020127", listed: true, armed: false };
const c = (state: string, more = {}) => ({ state, switchable: true, size: 1, ...more });
const cells = { gold: c("off", { per_weekend: true, weekend: W, weekend_next: { ...W, friday: "2027-01-08" } }), rsi: c("dry"), hand_copy: c("off", { size: null }) };
const g: Grid = {
  at: "2026-12-30T05:00:00Z",
  accounts: [{ label: "A1", status: "open", founder: false }, { label: "A3", status: "open", founder: false }],
  sleeves: [{ key: "gold", title: "Gold ladder", switchable: true }, { key: "rsi", title: "RSI rule", switchable: true },
    { key: "hand_copy", title: "Hand copy", switchable: true }, { key: "ltf", title: "LTF", switchable: false }],
  cells: { A1: cells, A3: { ...cells, ltf: { state: "not set up", switchable: false } } },
  features: ["cancel", "all", "size", "weekend", "batch", "names"],
  sizes: { gold: [0.25, 0.5, 0.75, 1, 1.5], rsi: [0.25, 0.5, 0.75, 1] },
  names: { A3: "Ravi" },
} as unknown as Grid;

describe("a list of changes", () => {
  it("has the VM's exact text and nonce", async () => {
    const l: Change[] = [{ account: "A1", sleeve: "gold", on: true, size: 1.5, weekend: "2027-01-01" }, { account: "A3", sleeve: "rsi", on: false }];
    expect(listText(l)).toBe("A1:gold:on:x1.5:w2027-01-01,A3:rsi:off");
    const p = { id: "11111111-1111-4111-8111-111111111111", batch: listText(l), issued_at: "2026-12-30T05:00:00Z" };
    expect(await nonceForBatch(p)).toBe("f64b985c96aa40a1b6e85d9554a2baed9c612160cb23f463cdc4f1f0b0af73c4");
    expect(await nonceOf({ ...p, account: "list", sleeve: "", on: true, state: "s", verifier: "v" })).toBe(await nonceForBatch(p));
  });
  it("takes only what the grid offers, in the one exact form", () => {
    const ok = "A1:gold:on:x1.5:w2027-01-01,A1:gold:on:x1.5:w2027-01-08,A3:rsi:on:x0.5,A3:hand_copy:on";
    expect(listText(parseChanges(g, ok)!)).toBe(ok);
    for (const bad of ["", "A1:rsi", "A1:rsi:on:x1.5", "A1:rsi:off:x0.5", "A1:rsi:on:x0.50", "A1:gold:on", "A1:gold:on:w2027-01-15", "A3:ltf:on", "A9:rsi:on",
      "A1:rsi:on,A1:rsi:off", "A1:gold:on:x1:w2027-01-01,A1:gold:on:x0.5:w2027-01-08", "A1:hand_copy:on:x0.5", " A1:rsi:on", "A1:rsi:on,"])
      expect(parseChanges(g, bad), bad).toBeNull();
    expect(parseChanges({ ...g, features: ["cancel"] }, ok)).toBeNull(); // the VM does not read lists yet
  });
  it("the longest list still fits the sealed cookie and the VM's request limit", async () => {
    const p = { id: crypto.randomUUID(), account: "list", sleeve: "", on: true, batch: "x".repeat(MAX_LIST_CHARS), issued_at: "2026-12-30T05:00:00Z",
      state: "s".repeat(43), verifier: "v".repeat(64) };
    const now = Math.floor(Date.now() / 1000), sealed = await sealPending("k".repeat(48), p, now);
    expect(sealed.length).toBeLessThan(4000);
    expect((await openPending("k".repeat(48), sealed, now))?.batch).toBe(p.batch);
    expect(JSON.stringify(requestBody(p, "t".repeat(1500))).length).toBeLessThan(8192);
    expect(Object.keys(requestBody(p, "t")).sort()).toEqual(["batch", "id", "id_token", "issued_at"]);
  });
  it("\"All on\" names gold's coming weekend and sizes only the sized sleeves", () => {
    const l = allChanges(g, "A1", true, 0.5);
    expect(l.map(changeText).sort()).toEqual(["A1:gold:on:x0.5:w2027-01-01", "A1:hand_copy:on", "A1:rsi:on:x0.5"]);
  });
});

describe("the banner's state of a list", () => {
  const r = { id: "i", at: "2026-12-30T05:00:00Z", batch: true, n: 2, code: "K7Q2", items: [{ account: "A1", sleeve: "rsi", status: "pass" as const }] };
  it("waits for the yes, is held by a window, and ends", () => {
    expect(waitingOf("i", { ...r, status: "waiting for the founder's Telegram yes" })).toMatchObject({ kind: "yes", batch: true, n: 2, code: "K7Q2" });
    expect(waitingOf("i", { ...r, status: "held until the window 15:45-16:11 UTC ends" })).toMatchObject({ kind: "held", batch: true });
    for (const status of ["applied", "stopped", "refused", "expired", "cancelled", "no change"]) expect(waitingOf("i", { ...r, status })).toBeNull();
  });
});

describe("display names", () => {
  it("always keep the code beside them", () => {
    expect(both(g, "A3")).toBe("Ravi (A3)");
    expect(both(g, "A1")).toBe("A1");
  });
  it("accept the same words the VM does", () => {
    const ok = new RegExp(`^(?:${NAME_PATTERN})$`, "u");
    for (const n of ["Ravi Kumar", "M. O'Neil", "Zoë", "A (2)", "x".repeat(24)]) expect(ok.test(n), n).toBe(true);
    for (const n of ["", " a", "a<b>", "a\nb", "x".repeat(25), "-a"]) expect(ok.test(n), n).toBe(false);
  });
});
