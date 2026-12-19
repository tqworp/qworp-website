// PR-158 item 4: what each grid cell shows, the tiles, the waiting banner's expiry, the account cards.
import { describe, expect, it } from "vitest";
import type { Grid, Result } from "@/lib/dash/panel";
import { cards, cellUi, signedPct, signedUsd, tiles, usd, waitingOf } from "@/lib/dash/view";

const S = { key: "hand_copy", switchable: true }, NS = { key: "weekly_fly", switchable: false };
const A3 = { label: "A3", founder: false }, BS = { label: "B_short", founder: true };
const ID = "3f2b6c1e-9a4d-4b7e-8c21-5d6e7f8a9b0c";
const waiting: Result = { id: ID, status: "waiting for the founder's Telegram yes", at: "2026-12-23T12:31:05Z", account: "A3",
  sleeve: "hand_copy", on: false, code: "K7Q2" };

describe("cells", () => {
  it("a templated sleeve on a set-up account is a live toggle that asks for the other state", () => {
    expect(cellUi(S, { state: "on", switchable: true }, A3, null)).toMatchObject({ kind: "toggle", on: true, disabled: false, next: "off", label: "On" });
    expect(cellUi(S, { state: "off", switchable: true }, A3, null)).toMatchObject({ disabled: false, next: "on", label: "Off" });
  });
  it("the waiting request's cell is the dashed, disabled toggle; other toggles wait too", () => {
    const w = waitingOf(ID, waiting);
    expect(cellUi(S, { state: "on", switchable: true }, A3, w)).toMatchObject({ wait: true, disabled: true, label: "Awaiting your yes" });
    expect(cellUi({ key: "straddle", switchable: true }, { state: "off", switchable: true }, A3, w))
      .toMatchObject({ disabled: true, hint: "Another request is waiting" });
  });
  it("not set up: source account, not on this account, or not yet switchable", () => {
    expect(cellUi(S, { state: "not set up", switchable: false }, BS, null)).toEqual({ kind: "text", label: "Source account" });
    expect(cellUi({ key: "straddle", switchable: true }, { state: "not set up", switchable: true }, BS, null))
      .toEqual({ kind: "text", label: "Not on this account" });
    expect(cellUi(NS, { state: "not set up", switchable: false }, A3, null)).toMatchObject({ kind: "toggle", disabled: true, label: "Not yet switchable" });
  });
  it("a sleeve with no template shows its state on a disabled toggle", () => {
    expect(cellUi(NS, { state: "on", switchable: false }, A3, null)).toMatchObject({ on: true, disabled: true, label: "On" });
    expect(cellUi(NS, { state: "dry", switchable: false }, A3, null)).toMatchObject({ on: false, disabled: true, label: "Dry run" });
    expect(cellUi(S, { state: "off", switchable: false, note: "the hand mirror has no namespace" }, A3, null)).toMatchObject({ disabled: true });
  });
});

describe("waiting request", () => {
  it("expires 10 minutes after the ask unless the VM gives expires_at", () => {
    expect(waitingOf(ID, waiting)).toMatchObject({ kind: "yes", code: "K7Q2", expiresAt: "2026-12-23T12:41:05Z" });
    expect(waitingOf(ID, { ...waiting, expires_at: "2026-12-23T12:40:00Z" })?.expiresAt).toBe("2026-12-23T12:40:00Z");
  });
  it("filed, guard wait, or done", () => {
    expect(waitingOf(ID, null)).toEqual({ id: ID, kind: "filed" });
    expect(waitingOf(ID, { ...waiting, status: "approved; waiting for the guard window 11:30-12:05 to end" })?.kind).toBe("guard");
    for (const s of ["applied", "refused", "expired", "cancelled", "no change", "stopped"]) expect(waitingOf(ID, { ...waiting, status: s })).toBeNull();
    expect(waitingOf(null, null)).toBeNull();
  });
});

describe("tiles and cards", () => {
  const g: Grid = {
    at: "2026-12-23T12:30:00Z",
    accounts: [{ label: "A3", status: "open", founder: false }, { label: "A9", status: "open", founder: false }, { label: "A8", status: "closed", founder: false }],
    sleeves: [{ key: "hand_copy", title: "Hand copy", switchable: true }],
    cells: { A3: { hand_copy: { state: "on", switchable: true } }, A9: { hand_copy: { state: "off", switchable: true } } },
    venue: { A9: { equity: 512.5 } },
  };
  it("count open accounts and sleeves on", () => {
    expect(tiles(null, g, null)).toEqual({ equity: null, accounts: 2, sleevesOn: 1, waiting: 0 });
  });
  it("a new key in the grid gets a card with its venue equity before the snapshot knows it", () => {
    const c = cards(null, g);
    expect(c.map((x) => x.label)).toEqual(["A3", "A9"]);
    expect(c[1]).toMatchObject({ equity: 512.5, rows: null });
  });
  it("money and percent with a true minus", () => {
    expect(usd(-844.58)).toBe("−$844.58"); expect(signedUsd(314.54)).toBe("+$314.54"); expect(usd(16622.4, false)).toBe("$16,622");
    expect(signedPct(-0.25)).toBe("−25.0%"); expect(signedPct(0.034)).toBe("+3.4%");
  });
});

describe("PR-159 item 6: a toggle that cannot act is disabled, with the reason", () => {
  it("a stale grid disables every live toggle and says why; a waiting request still takes precedence", () => {
    const why = "The VM has not reported for 12 min; switches wait until it does";
    expect(cellUi(S, { state: "off", switchable: true }, A3, null, why)).toMatchObject({ kind: "toggle", disabled: true, hint: why });
    expect(cellUi(S, { state: "off", switchable: true }, A3, null, null)).toMatchObject({ disabled: false });
    const w = waitingOf(ID, waiting);
    expect(cellUi({ key: "straddle", switchable: true }, { state: "off", switchable: true }, A3, w, why))
      .toMatchObject({ disabled: true, hint: "Another request is waiting" });
    expect(cellUi(NS, { state: "on", switchable: false }, A3, null, why)).toMatchObject({ disabled: true });
  });
});
