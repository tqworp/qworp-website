"use client";
// PR-167 item 4: one row for each account, one column for each sleeve's result, a total row. Press a heading to sort (again
// to turn it round); the total row stays last. Accounts with nothing to show in a column come after those with a figure.
// Go note 1: "Name (code)"; each account's total in dollars; what "Other" holds, on hover, touch or keyboard focus.
import { useState } from "react";
import { bothOf, dayMonth, signedPct, signedUsd, tone, usd, type AccountTable, type CardRow, type TableRow } from "@/lib/dash/view";

type Col = { key: string; title: string; hint?: string; val: (r: TableRow) => number | string | null };
type Tip = { x: number; y: number; who: string; rows: CardRow[] };

export function AccountsTable({ t, names }: { t: AccountTable; names: Record<string, string> }) {
  const [sort, setSort] = useState<{ key: string; up: boolean } | null>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const cols: Col[] = [
    { key: "name", title: "Account", val: (r) => bothOf(names, r.label).toLowerCase() },
    { key: "equity", title: "Equity", val: (r) => r.equity },
    { key: "since", title: "Started", val: (r) => r.since },
    { key: "ret", title: "Since start", val: (r) => r.ret },
    { key: "ref", title: "From ref. date", val: (r) => r.ref?.value ?? null },
    { key: "gain", title: "Total", hint: "Dollars made or lost since the start, deposits and withdrawals left out", val: (r) => r.gain },
    ...t.sleeves.map((s) => ({ key: `s:${s}`, title: s, val: (r: TableRow) => r.by[s] ?? null })),
  ];
  const by = sort && cols.find((c) => c.key === sort.key);
  const rows = by ? [...t.rows].sort((a, b) => {
    const x = by.val(a), y = by.val(b);
    if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
    return (x < y ? -1 : x > y ? 1 : 0) * (sort.up ? 1 : -1);
  }) : t.rows;
  const press = (key: string) => setSort((s) => (s?.key === key ? { key, up: !s.up } : { key, up: key === "name" || key === "since" }));
  const show = (el: HTMLElement, r: TableRow) => {
    const b = el.getBoundingClientRect();
    setTip({ x: Math.max(8, Math.min(b.right, window.innerWidth - 8)), y: b.bottom + 6, who: bothOf(names, r.label), rows: r.other });
  };
  const money = (v: number | null | undefined) => <span className={v == null ? "m" : tone(v)}>{v == null ? "\u2014" : signedUsd(v)}</span>;
  const cells = (r: TableRow) => (
    <>
      <td className="num">{usd(r.equity)}</td>
      <td className="m">{r.since ? dayMonth(r.since) : "\u2014"}</td>
      <td className={`num ${r.ret == null ? "m" : tone(r.ret)}`}>{r.ret == null ? "\u2014" : signedPct(r.ret)}</td>
      <td className={`num ${r.ref ? tone(r.ref.value) : "m"}`}>{r.ref ? <>{signedPct(r.ref.value)}<span className="m qd-block qd-small">from {dayMonth(r.ref.from)}</span></> : "\u2014"}</td>
      <td className="num qd-gain">{money(r.gain)}</td>
      {t.sleeves.map((s) => (
        <td key={s} className="num">
          {s === "Other" && r.other.length ? (
            <button type="button" className="qd-tipbtn" aria-label={`Other for ${bothOf(names, r.label)}: ${r.other.map((o) => `${o.name} ${signedUsd(o.value)}`).join(", ")}`}
              onMouseEnter={(e) => show(e.currentTarget, r)} onMouseLeave={() => setTip(null)}
              onFocus={(e) => show(e.currentTarget, r)} onBlur={() => setTip(null)} onClick={(e) => show(e.currentTarget, r)}>{money(r.by[s])}</button>
          ) : money(r.by[s])}
        </td>
      ))}
    </>
  );
  return (
    <div className="qd-tablebox" onScroll={() => setTip(null)}>
      <table className="t qd-acc">
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c.key} scope="col" aria-sort={sort?.key === c.key ? (sort.up ? "ascending" : "descending") : "none"}>
                <button type="button" className="qd-sort" title={c.hint} onClick={() => press(c.key)}>{c.title}<span aria-hidden="true">{sort?.key === c.key ? (sort.up ? " \u2191" : " \u2193") : ""}</span></button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row"><span className="qd-name">{bothOf(names, r.label)}</span></th>
              {cells(r)}
            </tr>
          ))}
        </tbody>
        <tfoot><tr><th scope="row">{t.total.label}</th>{cells(t.total)}</tr></tfoot>
      </table>
      {tip ? (
        <div className="qd-tip" role="tooltip" style={{ left: tip.x, top: tip.y }}>
          <div className="m">Other, {tip.who}</div>
          {tip.rows.map((o) => <div key={o.name} className="qd-tiprow"><span>{o.name}</span><span className={`num ${tone(o.value)}`}>{signedUsd(o.value)}</span></div>)}
        </div>
      ) : null}
    </div>
  );
}
