"use client";
// PR-167 item 4: one row for each account, one column for each sleeve's result, a total row. Press a heading to sort (again
// to turn it round); the total row stays last. Accounts with nothing to show in a column come after those with a figure.
import { useState } from "react";
import { dayMonth, signedPct, signedUsd, tone, usd, type AccountTable, type TableRow } from "@/lib/dash/view";

type Col = { key: string; title: string; val: (r: TableRow) => number | string | null };

export function AccountsTable({ t, names }: { t: AccountTable; names: Record<string, string> }) {
  const [sort, setSort] = useState<{ key: string; up: boolean } | null>(null);
  const cols: Col[] = [
    { key: "name", title: "Account", val: (r) => (names[r.label] || r.label).toLowerCase() },
    { key: "equity", title: "Equity", val: (r) => r.equity },
    { key: "since", title: "Started", val: (r) => r.since },
    { key: "ret", title: "Since start", val: (r) => r.ret },
    { key: "ref", title: "From ref. date", val: (r) => r.ref?.value ?? null },
    ...t.sleeves.map((s) => ({ key: `s:${s}`, title: s, val: (r: TableRow) => r.by[s] ?? null })),
  ];
  const by = sort && cols.find((c) => c.key === sort.key);
  const rows = by ? [...t.rows].sort((a, b) => {
    const x = by.val(a), y = by.val(b);
    if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
    return (x < y ? -1 : x > y ? 1 : 0) * (sort.up ? 1 : -1);
  }) : t.rows;
  const press = (key: string) => setSort((s) => (s?.key === key ? { key, up: !s.up } : { key, up: key === "name" || key === "since" }));
  const cells = (r: TableRow) => (
    <>
      <td className="num">{usd(r.equity)}</td>
      <td className="m">{r.since ? dayMonth(r.since) : "\u2014"}</td>
      <td className={`num ${r.ret == null ? "m" : tone(r.ret)}`}>{r.ret == null ? "\u2014" : signedPct(r.ret)}</td>
      <td className={`num ${r.ref ? tone(r.ref.value) : "m"}`}>{r.ref ? <>{signedPct(r.ref.value)}<span className="m qd-block qd-small">from {dayMonth(r.ref.from)}</span></> : "\u2014"}</td>
      {t.sleeves.map((s) => {
        const v = r.by[s];
        return <td key={s} className={`num ${v == null ? "m" : tone(v)}`} title={s === "Other" && r.other.length ? r.other.join(", ") : undefined}>{v == null ? "\u2014" : signedUsd(v)}</td>;
      })}
    </>
  );
  return (
    <div className="qd-tablebox">
      <table className="t qd-acc">
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c.key} scope="col" aria-sort={sort?.key === c.key ? (sort.up ? "ascending" : "descending") : "none"}>
                <button type="button" className="qd-sort" onClick={() => press(c.key)}>{c.title}<span aria-hidden="true">{sort?.key === c.key ? (sort.up ? " \u2191" : " \u2193") : ""}</span></button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row"><span className="qd-name">{names[r.label] || r.label}</span>{names[r.label] ? <span className="qd-code">{r.label}</span> : null}</th>
              {cells(r)}
            </tr>
          ))}
        </tbody>
        <tfoot><tr><th scope="row">{t.total.label}</th>{cells(t.total)}</tr></tfoot>
      </table>
    </div>
  );
}
