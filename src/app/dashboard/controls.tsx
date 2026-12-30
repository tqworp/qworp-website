"use client";
// PR-167 Part 3: the sleeve grid. A press on a toggle (or a size) no longer leaves the page: it adds the change to the pending
// list below; "Apply" files the whole list as one request (one Google sign-in, one Telegram yes). "Only this one" on a
// pending change, and a page without its script, use the single-switch route exactly as before. The list lives in this
// tab only (sessionStorage) and holds nothing but switch names. Every rule is checked again by the site's route and the VM.
import { useEffect, useSyncExternalStore, type FormEvent } from "react";
import {
  allChanges, allItems, allSizeable, batchable, both, changeKey, isSmall, listText, MAX_LIST_CHARS, nameOf, parseChanges, SIZES, sizeable, sizesFor,
  weekendable, type Change, type Grid, type Weekend,
} from "@/lib/dash/cells";
import { cellUi, dayMonth, SLEEVE_SUB, type Waiting } from "@/lib/dash/view";

// ---- the pending list, kept in this tab
const KEY = "qd_list", SENT = "qd_sent_after";
const subs = new Set<() => void>();
const readRaw = () => { try { return sessionStorage.getItem(KEY) || ""; } catch { return ""; } };
const write = (cs: Change[]) => { try { sessionStorage.setItem(KEY, listText(cs)); } catch { /* private mode: the list ends with the page */ } subs.forEach((f) => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

const ON = new Set(["on", "armed", "live", "halted"]);
const x = (z: number | null | undefined) => (z == null ? "" : ` ${z}x`);
function isOn(g: Grid, c: Change) {
  const k = g.cells[c.account]?.[c.sleeve];
  const w = c.weekend ? [k?.weekend, k?.weekend_next].find((q) => q?.friday === c.weekend) : null;
  return c.weekend ? !!w?.armed : ON.has(k?.state ?? "");
}
const curSize = (g: Grid, c: Change) => g.cells[c.account]?.[c.sleeve]?.size ?? null;
/** The change does something: another state, or another size on a gold weekend that is already armed. */
const changes = (g: Grid, c: Change) => isOn(g, c) !== c.on || (c.on && c.size != null && c.size !== curSize(g, c));
const fromText = (g: Grid, c: Change) => {
  const st = g.cells[c.account]?.[c.sleeve]?.state;
  if (c.sleeve === "gold") return isOn(g, c) ? `Armed${x(curSize(g, c))}` : "Not armed";
  return isOn(g, c) ? `On${x(curSize(g, c))}` : st === "dry" ? "Dry run" : "Off";
};
const toText = (g: Grid, c: Change) =>
  c.on ? `${c.sleeve === "gold" ? "Armed" : "On"}${x(c.size ?? curSize(g, c))}` : c.sleeve === "gold" ? "Not armed" : c.sleeve === "rsi" ? "Dry run" : "Off";

function usePending(g: Grid) {
  const raw = useSyncExternalStore(subscribe, readRaw, () => "");
  // one at a time: a change the grid no longer offers, or that is already so, drops out by itself
  const list = raw ? raw.split(",").flatMap((t) => parseChanges(g, t) ?? []).filter((c) => changes(g, c)) : [];
  const put = (cs: Change[]) => {
    const keep = new Map(list.map((c) => [changeKey(c), c]));
    for (const c of cs) {
      if (changes(g, c)) keep.set(changeKey(c), c); else keep.delete(changeKey(c));
      if (c.sleeve === "gold" && c.on && c.size != null) // one gold size per account, for every weekend in the list
        for (const [k, o] of keep) if (o.account === c.account && o.sleeve === "gold" && o.on) keep.set(k, { ...o, size: c.size });
    }
    write([...keep.values()]);
  };
  const drop = (c: Change) => write(list.filter((o) => changeKey(o) !== changeKey(c)));
  return { list, put, drop, clear: () => write([]) };
}
type P = ReturnType<typeof usePending>;

const Head = ({ g, label }: { g: Grid; label: string }) => <span className="qd-name">{both(g, label)}</span>;

function AllForms({ g, scope, w, blocked, label, p }: { g: Grid; scope: string; w: Waiting | null; blocked: string | null; label: string; p: P | null }) {
  return (
    <div className="qd-all">
      {(["on", "off"] as const).map((d) => {
        const its = allItems(g, scope, d === "on"), n = its.length, off = !!w || !!blocked || n === 0;
        const sel = d === "on" && !off && allSizeable(g, its) ? (
          <select name="size" className="qd-size" defaultValue="" aria-label={`Size for the sized sleeves turned on for ${label}`}
            title="Size for the sized sleeves: a share of the $1,000 cap">
            <option value="">as set</option>
            {SIZES.map((z) => <option key={z} value={String(z)}>{z}x</option>)}
          </select>
        ) : null;
        const why = w ? "Another request is waiting" : blocked ? blocked : n === 0 ? `Nothing to switch ${d}`
          : p ? `Adds ${n} change${n === 1 ? "" : "s"} to the list below` : `${n} switch${n === 1 ? "" : "es"}, one Telegram yes`;
        const add = (e: FormEvent<HTMLFormElement>) => {
          if (!p) return;
          e.preventDefault();
          const z = new FormData(e.currentTarget).get("size");
          p.put(allChanges(g, scope, d === "on", z ? Number(z) : null));
        };
        return (
          <form key={d} method="post" action="/api/panel/switch-all" onSubmit={add}>
            <input type="hidden" name="scope" value={scope} />
            <input type="hidden" name="on" value={d} />
            {sel}
            <button type="submit" className="qd-allbtn" disabled={off} title={why}
              aria-label={`Turn every switchable sleeve ${d} for ${label}${off ? ` (${why})` : ""}`}>All {d}{n ? ` (${n})` : ""}</button>
          </form>
        );
      })}
    </div>
  );
}

// PR-160 go note 9 s1: what one gold weekend is -- the Friday, the expiry the ladder sells and whether Delta lists it.
function WeekendLine({ k, lead }: { k: Weekend; lead: string }) {
  const listed = k.listed === true ? "listed" : k.listed === false ? "not listed yet" : "listing unknown";
  return (
    <div className="m qd-sub" title={k.text || undefined}>
      {lead} Fri {dayMonth(k.friday)} only · expiry {k.expiry_code ?? "—"} {listed}
      {k.lots?.atm_per_side != null ? ` · ATM ${k.lots.atm_per_side}+${k.lots.atm_per_side} lots` : ""}
    </div>
  );
}

/** One switch: the form the single path posts, whose press goes to the list instead while the VM reads lists. */
function Switch({ g, a, sleeve, title, weekend, on, disabled, waiting, label, hint, aria, p }: { g: Grid; a: string; sleeve: string; title: string;
  weekend: Weekend | null; on: boolean; disabled: boolean; waiting?: boolean; label: string; hint?: string; aria: string; p: P | null }) {
  const base: Change = { account: a, sleeve, on: !on, ...(weekend ? { weekend: weekend.friday } : {}) };
  const mine = p?.list.find((c) => changeKey(c) === changeKey(base));
  const shown = mine ? mine.on : on;
  const cur = curSize(g, base);
  // a size beside "on"; with lists also on an armed gold weekend, whose size may change without switching it off
  // (not on a weekend sold as several ladders: its sizes are fixed in the sale's own setting, not the one shown here)
  const special = !!weekend?.expiry_code?.includes("+");
  const sized = !disabled && sizeable(g, a, sleeve) && (!on || (!!p && sleeve === "gold" && !!weekend && !special));
  const knob = (
    <button type={disabled ? "button" : "submit"} className={`tg${shown ? " on" : ""}${waiting || mine ? " wait" : ""}`} aria-pressed={shown}
      aria-label={aria} disabled={disabled} title={hint || undefined}><i /></button>
  );
  const lab = <span className={waiting || mine ? "w" : on ? "" : "m"}>{mine ? `Pending: ${toText(g, mine)}` : label}</span>;
  if (disabled) return <div className="c">{knob}{lab}</div>;
  const press = (e: FormEvent<HTMLFormElement>) => {
    if (!p) return;
    e.preventDefault();
    if (mine && mine.on !== on) return p.drop(mine); // pressed again: taken back
    const z = new FormData(e.currentTarget).get("size");
    p.put([{ ...base, ...(base.on && z ? { size: Number(z) } : {}) }]);
  };
  return (
    <form method="post" action="/api/panel/switch" className="c" onSubmit={press}>
      <input type="hidden" name="account" value={a} />
      <input type="hidden" name="sleeve" value={sleeve} />
      <input type="hidden" name="on" value={on ? "off" : "on"} />
      {weekend ? <input type="hidden" name="weekend" value={weekend.friday} /> : null}
      {knob}
      {sized ? (
        <select key={`${mine?.size ?? cur}`} name={on ? undefined : "size"} className="qd-size" defaultValue={String(mine?.size ?? cur ?? 1)}
          aria-label={`Size for ${title.toLowerCase()} on ${both(g, a)}`} title={sleeve === "gold" ? "Size: times $1,000" : "Size: a share of the $1,000 cap"}
          onChange={(e) => { if (p && (on || mine?.on)) p.put([{ ...base, on: true, size: Number(e.target.value) }]); }}>
          {[...new Set([...(cur != null && !sizesFor(g, sleeve).includes(cur) ? [cur] : []), ...sizesFor(g, sleeve)])].map((z) =>
            <option key={z} value={String(z)}>{z}x</option>)}
        </select>
      ) : null}
      {lab}
    </form>
  );
}

function PendingList({ g, p, lastId, titles }: { g: Grid; p: P; lastId: string | null; titles: Record<string, string> }) {
  const text = listText(p.list), n = p.list.length, long = text.length > MAX_LIST_CHARS;
  if (!n) return null;
  return (
    <section className="qd-pend" aria-label="Pending changes">
      <div className="qd-pend-head">
        <strong>{n} pending change{n === 1 ? "" : "s"}</strong>
        <span className="m">Nothing is sent until you press Apply.</span>
      </div>
      <ul>
        {p.list.map((c) => (
          <li key={changeKey(c)}>
            <span className="qd-pend-what"><b>{both(g, c.account)}</b> · {titles[c.sleeve] ?? c.sleeve}{c.weekend ? `, Fri ${dayMonth(c.weekend)}` : ""}</span>
            <span className="qd-pend-ch"><span className="m">{fromText(g, c)}</span> → <span className="w">{toText(g, c)}</span></span>
            <span className="qd-pend-act">
              <form method="post" action="/api/panel/switch" onSubmit={() => p.drop(c)}>
                <input type="hidden" name="account" value={c.account} />
                <input type="hidden" name="sleeve" value={c.sleeve} />
                <input type="hidden" name="on" value={c.on ? "on" : "off"} />
                {c.size != null ? <input type="hidden" name="size" value={String(c.size)} /> : null}
                {c.weekend ? <input type="hidden" name="weekend" value={c.weekend} /> : null}
                <button type="submit" className="qd-link" title="Send this change alone, as before">Only this one</button>
              </form>
              <button type="button" className="qd-link" onClick={() => p.drop(c)} aria-label={`Remove ${both(g, c.account)} ${titles[c.sleeve] ?? c.sleeve} from the list`}>Remove</button>
            </span>
          </li>
        ))}
      </ul>
      <form method="post" action="/api/panel/batch" className="qd-pend-go"
        onSubmit={() => { try { sessionStorage.setItem(SENT, lastId ?? "none"); } catch { /* the list then stays until cleared */ } }}>
        <input type="hidden" name="changes" value={text} />
        <button type="submit" className="qd-apply" disabled={long}>Apply {n} change{n === 1 ? "" : "s"}</button>
        <button type="button" className="qd-cancel" onClick={p.clear}>Clear the list</button>
        <span className="m">{long ? "The list is too long for one Apply: take some changes out."
          : "Google sign-in, a check of all changes together, then one Telegram message with one yes."}</span>
      </form>
    </section>
  );
}

/** One row a sleeve: the main table's, and the small strategies' own table. */
function SleeveRows({ g, sleeves, accts, w, blocked, p }: { g: Grid; sleeves: Grid["sleeves"]; accts: Grid["accounts"]; w: Waiting | null; blocked: string | null; p: P | null }) {
  return (
    <>
      {sleeves.map((s) => (
        <tr key={s.key}>
          <th scope="row">
            <div className="qd-sleeve">{s.title}</div>
            {SLEEVE_SUB[s.key] ? <div className="m qd-sub">{SLEEVE_SUB[s.key].replace("B_short", both(g, "B_short"))}</div> : null}
          </th>
          {accts.map((a) => {
            const cell = g.cells[a.label]?.[s.key];
            const u = cellUi(s, cell, a, w, blocked);
            if (u.kind === "text") return <td key={a.label}><span className="m">{u.label}</span></td>;
            const lower = s.title.toLowerCase();
            const wk = (k: Weekend | null | undefined) => (k && weekendable(g, a.label, s.key, k.friday) ? k : null);
            const w0 = wk(cell?.weekend), w1 = wk(cell?.weekend_next);
            return (
              <td key={a.label}>
                <Switch g={g} a={a.label} sleeve={s.key} title={s.title} weekend={w0} on={u.on} disabled={u.disabled} waiting={u.wait}
                  label={u.label} hint={u.hint} p={p}
                  aria={u.disabled ? `${both(g, a.label)} ${lower}, ${u.label.toLowerCase()}` : `Turn ${lower} ${u.next} for ${both(g, a.label)}`} />
                {w0 ? <WeekendLine k={w0} lead="Arms" /> : null}
                {w1 ? (
                  <Switch g={g} a={a.label} sleeve={s.key} title={s.title} weekend={w1} on={!!w1.armed} disabled={u.disabled} p={p}
                    label={`Next: Fri ${dayMonth(w1.friday)}${w1.armed ? " (armed)" : ""}`} hint={w1.text || undefined}
                    aria={`${w1.armed ? "Cancel" : "Arm"} ${lower} for ${both(g, a.label)}, weekend of Friday ${dayMonth(w1.friday)}`} />
                ) : null}
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}

export function Controls({ g, w, blocked, lastId }: { g: Grid; w: Waiting | null; blocked: string | null; lastId: string | null }) {
  const pend = usePending(g);
  const p = batchable(g) ? pend : null;
  useEffect(() => { // the list was filed (this browser's last request is a new one): it is the VM's now
    try {
      const before = sessionStorage.getItem(SENT);
      if (before && before !== (lastId ?? "none")) { sessionStorage.removeItem(SENT); write([]); }
    } catch { /* no storage: nothing to clear */ }
  }, [lastId]);
  const accts = g.accounts.filter((a) => a.status === "open");
  const all = !!g.features?.includes("all");
  const small = g.sleeves.filter((s) => isSmall(s.key));
  const smallOn = accts.reduce((n, a) => n + small.filter((s) => ON.has(g.cells[a.label]?.[s.key]?.state ?? "")).length, 0);
  const titles = Object.fromEntries(g.sleeves.map((s) => [s.key, s.title]));
  return (
    <>
      {all ? (
        <div className="qd-allrow">
          <span className="m">All accounts</span>
          <AllForms g={g} scope="*" w={w} blocked={blocked} label="every account" p={p} />
        </div>
      ) : null}
      <div className="qd-tablebox">
        <table className="t">
          <thead>
            <tr>
              <th scope="col" style={{ width: 148 }}>Sleeve</th>
              {accts.map((a) => <th key={a.label} scope="col"><Head g={g} label={a.label} /></th>)}
            </tr>
          </thead>
          <tbody>
            <SleeveRows g={g} sleeves={g.sleeves.filter((s) => !isSmall(s.key))} accts={accts} w={w} blocked={blocked} p={p} />
          </tbody>
          {all ? (
            <tfoot>
              <tr>
                <th scope="row"><div className="qd-sleeve">All sleeves</div></th>
                {accts.map((a) => <td key={a.label}><AllForms g={g} scope={a.label} w={w} blocked={blocked} label={both(g, a.label)} p={p} /></td>)}
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
      {small.length ? (
        <details className="qd-smalls">
          <summary>Small strategies ({small.length}), {smallOn ? `${smallOn} on` : "none on"}</summary>
          <p className="m">$100 a trade, $1,000 an account for all of them together. &quot;All on&quot; leaves them out; &quot;All off&quot; takes them in.</p>
          <div className="qd-tablebox">
            <table className="t">
              <thead><tr><th scope="col" style={{ width: 190 }}>Strategy</th>{accts.map((a) => <th key={a.label} scope="col"><Head g={g} label={a.label} /></th>)}</tr></thead>
              <tbody><SleeveRows g={g} sleeves={small} accts={accts} w={w} blocked={blocked} p={p} /></tbody>
            </table>
          </div>
        </details>
      ) : null}
      {p && !w && !blocked ? <PendingList g={g} p={p} lastId={lastId} titles={titles} /> : null}
      {g.features?.includes("names") ? (
        <details className="qd-names">
          <summary>Account names</summary>
          <form method="post" action="/api/panel/names">
            {accts.map((a) => (
              <label key={a.label}><span className="qd-code">{a.label}</span>
                <input name={`name_${a.label}`} defaultValue={nameOf(g, a.label) ?? ""} maxLength={24} placeholder="Name shown for this account" autoComplete="off" spellCheck={false} /></label>
            ))}
            <button type="submit" className="qd-allbtn">Save names</button>
            <span className="m">Shown here and in the panel&apos;s Telegram messages, with the code after it in brackets. Leave empty for the code alone.</span>
          </form>
        </details>
      ) : null}
    </>
  );
}
