// A SYNTHETIC snapshot (made-up names and numbers) in the trading side's schema. This repository is public.
export const FAKE_NAME = "Zelda Fictional";
export const fixture = {
  schema: 1,
  generated_at: "",
  notes: ["Money in / out include transfers between sub-accounts.", "Synthetic note."],
  accounts: [
    {
      label: "B_short", name: FAKE_NAME, equity: 1000, wallet_balance: 990,
      latest_flow: { at: "2026-11-01T00:00:00+00:00", type: "deposit", amount: 100 },
      deposits: 1100, withdrawals: 0, transfers_in: 0, transfers_out: 0, realised_pnl: -100, income: { TFC_USD: 1.5 },
      return_since_start: -0.09, cagr: null, days: 20, history_from: "2026-10-12T00:00:00+00:00", history_note: null,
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
