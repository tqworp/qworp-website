// PR-153 (r3) panel, site side: the nonce must equal the VM's (qworp_panel/request.py nonce_for, vectors computed there),
// only switchable sleeves of open accounts are askable, the pending switch cookie is sealed and expires.
import { describe, expect, it } from "vitest";
import { askable, isoSeconds, nonceFor, openPending, sealPending, UUID4, type Grid } from "@/lib/dash/panel";

const SECRET = Buffer.alloc(48, 5).toString("base64");
const R = { id: "3f2b6c1e-9a4d-4b7e-8c21-5d6e7f8a9b0c", account: "A3", sleeve: "hand_copy", on: true, issued_at: "2026-12-23T12:39:30Z" };

describe("nonce", () => {
  it("matches the VM's nonce_for byte for byte", async () => {
    expect(await nonceFor(R)).toBe("8f8600f6389500d052674ee6a5759546516b394990df164d0dae9f3947dcce69");
    expect(await nonceFor({ ...R, on: false })).toBe("0697b8a74dc76f0c1293b59578013c64d67e270751b29ed6bc825b4db62b094e");
  });
  it("request ids and times have the VM's shapes", () => {
    expect(UUID4.test(crypto.randomUUID())).toBe(true);
    expect(isoSeconds(Date.UTC(2026, 11, 23, 12, 39, 30, 789))).toBe("2026-12-23T12:39:30Z");
  });
});

describe("askable", () => {
  const g: Grid = {
    at: "2026-12-23T12:39:00Z",
    accounts: [{ label: "A3", status: "open", founder: false }, { label: "A9", status: "closed", founder: false }],
    sleeves: [{ key: "hand_copy", title: "Hand copy", switchable: true }, { key: "weekly_fly", title: "Weekly fly", switchable: false }],
    cells: { A3: { hand_copy: { state: "off", switchable: true }, weekly_fly: { state: "not set up", switchable: false } },
      A9: { hand_copy: { state: "off", switchable: true } } },
  };
  it("only a switchable sleeve of an open account in the grid", () => {
    expect(askable(g, "A3", "hand_copy")).toBe(true);
    expect(askable(g, "A3", "weekly_fly")).toBe(false);
    expect(askable(g, "A9", "hand_copy")).toBe(false);
    expect(askable(g, "A4", "hand_copy")).toBe(false);
    expect(askable(g, "A3", "size")).toBe(false);
  });
});

describe("pending switch cookie", () => {
  const P = { ...R, state: "s", verifier: "v" };
  const T = 1_800_000_000;
  it("round-trips for 10 minutes, then is gone", async () => {
    const tok = await sealPending(SECRET, P, T);
    expect(await openPending(SECRET, tok, T + 599)).toEqual(P);
    expect(await openPending(SECRET, tok, T + 601)).toBeNull();
  });
  it("refuses a tampered or foreign cookie", async () => {
    const tok = await sealPending(SECRET, P, T);
    expect(await openPending(SECRET, tok.slice(0, -2) + "xx", T + 1)).toBeNull();
    expect(await openPending(Buffer.alloc(48, 6).toString("base64"), tok, T + 1)).toBeNull();
  });
});
