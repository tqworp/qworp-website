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

// PR-156: the snapshot after the VM kit (net money in + moves, A_long's time-weighted return, sleeves from the PR-154
// pass, live sleeve states). Synthetic numbers.
export const fixture156 = {
  ...fixture,
  notes: ["Synthetic note. CAGR is shown from 180 days, with the days beside it."],
  accounts: [
    {
      ...fixture.accounts[0], label: "A_long", net_in: 802.78, moves: 32, deposits: 40000, withdrawals: 39197.22,
      twr: { from: "2026-12-04T00:15:00+00:00", value: 0.0421, readings: 300 },
      strategies: [
        { name: "Daily straddle", armed: false, note: "disarmed", positions: [] },
        { name: "Funding carry (PR-150)", armed: true, note: "", positions: [{ symbol: "EVAAUSD", size: -28 }] },
        { name: "Hand / other", armed: null, note: "", positions: [{ symbol: "XAUTUSD", size: -1620 }] },
      ],
      sleeves: {
        from: "2026-09-04T00:00:00+00:00", total: 120.5, wallet_total: 120.49, unknown_fills: 0,
        rows: [
          { name: "Hand trades", net: 100.25, fees: -40.5, funding: -1, open_value: 0, fills: 12 },
          { name: "PR-150 carry", net: 20.25, fees: -1.05, funding: 3.71, open_value: 120.51, fills: 13 },
        ],
      },
    },
  ],
  total: { ...fixture.total, net_in: 802.78, moves: 32 },
};

// PR-153 (r3): what the VM publishes for the panel (shape of qworp_panel main.snapshot).
const cell = (state: string, switchable: boolean, extra: Record<string, unknown> = {}) => ({ state, switchable, ...extra });
export const panelGrid = {
  at: "2026-12-17T09:30:00Z",
  features: ["cancel"],
  accounts: [
    { label: "B_short", status: "open", founder: true }, { label: "A_long", status: "open", founder: true },
    { label: "A1", status: "open", founder: false }, { label: "A3", status: "open", founder: false },
  ],
  sleeves: [
    { key: "straddle", title: "Daily straddle", switchable: true }, { key: "hand_copy", title: "Hand copy", switchable: true },
    { key: "core_mirror", title: "CORE mirror", switchable: true }, { key: "weekly_fly", title: "Weekly fly", switchable: false },
  ],
  cells: {
    B_short: { straddle: cell("on", true, { size_rule: "1.5x eq, cap 500" }), hand_copy: cell("not set up", false, { note: "the founder's account: hand trades are placed here, not copied" }), core_mirror: cell("not set up", false, { note: "decision source (CORE runs here)" }), weekly_fly: cell("on", false) },
    A_long: { straddle: cell("not set up", true), hand_copy: cell("off", true), core_mirror: cell("off", true), weekly_fly: cell("not set up", false) },
    A1: { straddle: cell("on", true), hand_copy: cell("on", true), core_mirror: cell("on", true), weekly_fly: cell("on", false) },
    A3: { straddle: cell("on", true, { last: "16 Dec 66 lots, -43.71" }), hand_copy: cell("off", true), core_mirror: cell("off", true, { note: "not in the mirror list" }), weekly_fly: cell("not set up", false) },
  },
};
