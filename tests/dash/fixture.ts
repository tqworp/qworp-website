// A SYNTHETIC snapshot (made-up names and numbers) in the trading side's schema. This repository is public.
export const FAKE_NAME = "Zelda Fictional";
export const fixture = {
  schema: 1,
  generated_at: "",
  notes: ["Money in / out include transfers between sub-accounts.", "Synthetic note. CAGR is shown from 30 days, with the days beside it."],
  accounts: [
    {
      label: "B_short", name: FAKE_NAME, equity: 1000, wallet_balance: 990,
      latest_flow: { at: "2026-11-01T00:00:00+00:00", type: "deposit", amount: 100 },
      deposits: 1100, withdrawals: 0, transfers_in: 0, transfers_out: 0, realised_pnl: -100, income: { TFC_USD: 1.5 },
      return_since_start: -0.09, cagr: 0.777, days: 20, history_from: "2026-10-12T00:00:00+00:00", history_note: null,
      margin_use: 0.4, ledger_updated_at: "2026-11-01T00:00:00+00:00",
      strategies: [{ name: "CORE", armed: true, note: "", positions: [{ symbol: "BTCUSD", size: -1 }] }],
      sleeves: {
        rows: [
          { name: "Daily straddle", realised: -50, trades: 4, won_pct: 50 },
          { name: "CORE", realised: 20, trades: 1, won_pct: 100 },
          { name: "Fees", realised: -5, trades: null, won_pct: null },
        ],
        total: -35,
        open: [{ name: "Weekly fly", premium: 12, pnl_now: -3, at: "2026-11-01T00:00:00+00:00" }],
      },
    },
  ],
  total: {
    label: "All accounts", equity: 1000, deposits: 1100, withdrawals: 0, transfers_in: 0, transfers_out: 0,
    realised_pnl: -100, income: { TFC_USD: 1.5 }, return_since_start: -0.09, cagr: null, days: 20,
    history_from: "2026-10-12T00:00:00+00:00",
  },
};

// PR-153 (r3): what the VM publishes for the panel (shape of qworp_panel main.snapshot).
const cell = (state: string, switchable: boolean, extra: Record<string, unknown> = {}) => ({ state, switchable, ...extra });
export const panelGrid = {
  at: "2026-12-17T09:30:00Z",
  accounts: [
    { label: "B_short", status: "open", founder: true }, { label: "A_long", status: "open", founder: true },
    { label: "A1", status: "open", founder: false }, { label: "A3", status: "open", founder: false },
  ],
  sleeves: [
    { key: "straddle", title: "Daily straddle", switchable: true }, { key: "hand_copy", title: "Hand copy", switchable: true },
    { key: "core_mirror", title: "CORE mirror", switchable: true }, { key: "weekly_fly", title: "Weekly fly", switchable: false },
  ],
  cells: {
    B_short: { straddle: cell("on", true, { size_rule: "1.5x eq, cap 500" }), hand_copy: cell("source", true), core_mirror: cell("source", true), weekly_fly: cell("on", false) },
    A_long: { straddle: cell("not set up", true), hand_copy: cell("off", true), core_mirror: cell("off", true), weekly_fly: cell("not set up", false) },
    A1: { straddle: cell("on", true), hand_copy: cell("on", true), core_mirror: cell("on", true), weekly_fly: cell("on", false) },
    A3: { straddle: cell("on", true, { last: "16 Dec 66 lots, -43.71" }), hand_copy: cell("off", true), core_mirror: cell("off", true, { note: "not in the mirror list" }), weekly_fly: cell("not set up", false) },
  },
};
