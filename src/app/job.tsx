import { useState, type ReactNode } from "react";
import type { Tab } from "./admin";
import { TxSheet } from "./garage";
import { useT, type Key } from "./i18n";
import { Btn, Sheet } from "./ui";
import { addMonths, money, movements, sum, type AdminData, type Kind, type Ledger, type Movement, type Totals, type Tx } from "../shared";

export type Job = Ledger | "total";
export const JOBS: Ledger[] = ["turo", "rides", "uber"];
export const TABS_OF: Record<Ledger, Tab> = { turo: "cars", rides: "rides", uber: "uber" };
export type Point = { ym: string; v: Totals };

/** Six months ending in `month`, for one job or all of them. */
export const sixMonths = (moves: Movement[], month: string, job: Job): Point[] =>
  Array.from({ length: 6 }, (_, i) => addMonths(month, i - 5)).map((ym) => ({
    ym,
    v: sum(moves.filter((m) => m.date.startsWith(ym) && (job === "total" || m.business === job))),
  }));

export function Stats({ v }: { v: Totals }) {
  const { t } = useT();
  return (
    <dl className="stats">
      <div>
        <dt>
          <i className="dot in" />
          {t("income")}
        </dt>
        <dd>{money(v.in)}</dd>
      </div>
      <div>
        <dt>
          <i className="dot out" />
          {t("expenses")}
        </dt>
        <dd>{money(v.out)}</dd>
      </div>
      <div>
        <dt>{t("net")}</dt>
        <dd>{money(v.in - v.out)}</dd>
      </div>
    </dl>
  );
}

export function Legend() {
  const { t } = useT();
  return (
    <div className="legend">
      <span>
        <i className="dot in" />
        {t("income")}
      </span>
      <span>
        <i className="dot out" />
        {t("expenses")}
      </span>
    </div>
  );
}

const top = (data: Point[]) => Math.max(1, ...data.flatMap((x) => [x.v.in, x.v.out]));

/** Income and expenses side by side; tapping a month shows its numbers. */
export function Chart({ data }: { data: Point[] }) {
  const { t, monthShort, month: long } = useT();
  const last = data[data.length - 1].ym;
  const [peek, setPeek] = useState<string | null>(null);
  const max = top(data);
  const shown = data.find((x) => x.ym === (peek ?? last)) ?? data[data.length - 1];
  return (
    <>
      <div className="chart">
        {data.map((x) => (
          <button
            key={x.ym}
            type="button"
            aria-label={`${long(x.ym)}: ${t("income")} ${money(x.v.in)}, ${t("expenses")} ${money(x.v.out)}`}
            aria-pressed={x.ym === shown.ym}
            onPointerEnter={(e) => e.pointerType === "mouse" && setPeek(x.ym)}
            onFocus={() => setPeek(x.ym)}
            onClick={() => setPeek(x.ym)}
          >
            <span className="bars">
              <i className="in" style={{ height: `${(x.v.in / max) * 100}%` }} />
              <i className="out" style={{ height: `${(x.v.out / max) * 100}%` }} />
            </span>
            <span>{monthShort(x.ym)}</span>
          </button>
        ))}
      </div>
      <p className="readout">
        <strong>{monthShort(shown.ym)}</strong>
        <span>+{money(shown.v.in)}</span>
        <span>−{money(shown.v.out)}</span>
        <strong>= {money(shown.v.in - shown.v.out)}</strong>
      </p>
    </>
  );
}

/** The same six months, small, beside the job's result. */
export function MiniChart({ data }: { data: Point[] }) {
  const { monthShort } = useT();
  const max = top(data);
  return (
    <span className="mini" aria-hidden="true">
      <span className="mini-bars">
        {data.map((x) => (
          <span key={x.ym}>
            <i className="in" style={{ height: `${(x.v.in / max) * 100}%` }} />
            <i className="out" style={{ height: `${(x.v.out / max) * 100}%` }} />
          </span>
        ))}
      </span>
      <span className="mini-axis">
        <span>{monthShort(data[0].ym)}</span>
        <span>{monthShort(data[data.length - 1].ym)}</span>
      </span>
    </span>
  );
}

type Item = { name: string; amount: number };
function group(list: Movement[], name: (m: Movement) => string, amount = (m: Movement) => m.amount): Item[] {
  const by = new Map<string, number>();
  for (const m of list) by.set(name(m), (by.get(name(m)) ?? 0) + amount(m));
  return [...by].map(([n, a]) => ({ name: n, amount: a })).sort((a, b) => b.amount - a.amount);
}

/** Labeled bars. Results can be negative: those take the expense color and the minus sign. */
function Bars({ title, items, color }: { title: string; items: Item[]; color: Kind }) {
  if (items.length === 0) return null;
  const max = Math.max(1, ...items.map((x) => Math.abs(x.amount)));
  return (
    <section className="block">
      <h3>{title}</h3>
      <ul className="hbars">
        {items.map((x) => (
          <li key={x.name}>
            <span>
              {x.name}
              <b className="num">{money(x.amount)}</b>
            </span>
            <i className={x.amount < 0 ? "out" : color} style={{ width: `${(Math.abs(x.amount) / max) * 100}%` }} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function JobSheet({ job, d, month, onClose, go, foot }: { job: Job; d: AdminData; month: string; onClose: () => void; go: (t: Tab, ride?: string) => void; foot?: ReactNode }) {
  const { t, cat, day, month: long } = useT();
  const [all, setAll] = useState(false);
  const [entry, setEntry] = useState<Tx | Kind | null>(null);
  const moves = movements(d);
  const mine = moves.filter((m) => m.date.startsWith(month) && (job === "total" || m.business === job));
  const signed = (m: Movement) => (m.kind === "in" ? m.amount : -m.amount);
  const outs = mine.filter((m) => m.kind === "out");
  if (entry && job !== "total")
    return (
      <TxSheet
        key="entry"
        business={job}
        cars={d.vehicles.filter((v) => v.business === job)}
        x={typeof entry === "string" ? null : entry}
        kind={typeof entry === "string" ? entry : entry.kind}
        car={null}
        date={d.today.startsWith(month) ? d.today : `${month}-01`}
        onClose={() => setEntry(null)}
      />
    );
  const cars = group(
    mine,
    (m) => d.vehicles.find((v) => v.id === m.vehicle_id)?.name ?? t("no_car"),
    signed,
  );
  const weeks = Array.from({ length: 5 }, (_, i) => {
    const from = i * 7 + 1;
    const list = mine.filter((m) => m.kind === "in" && Math.floor((Number(m.date.slice(8)) - 1) / 7) === i);
    return { name: `${from}–${i === 4 ? new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate() : from + 6}`, amount: sum(list).in };
  }).filter((w) => w.amount > 0);
  const open = (m: Movement) => {
    const x = d.tx.find((y) => y.id === m.id);
    if (x && job !== "total") setEntry(x);
    else if (m.ride) go("rides", m.ride);
    else go(TABS_OF[m.business]);
  };
  return (
    <Sheet key="job" title={job === "total" ? t("total_title") : t(`biz_${job}` as Key)} onClose={onClose}>
      <p className="muted cap">{long(month)}</p>
      <Stats v={sum(mine)} />
      {job !== "total" && (
        <div className="pair">
          <Btn onClick={() => setEntry("in")}>{t("add_income")}</Btn>
          <Btn kind="soft" onClick={() => setEntry("out")}>
            {t("add_expense")}
          </Btn>
        </div>
      )}
      {job !== "total" && (
        <section className="block">
          <div className="card-head">
            <h3>{t("last6")}</h3>
            <Legend />
          </div>
          <Chart data={sixMonths(moves, month, job)} />
        </section>
      )}
      {job === "total" && mine.length > 0 && <Bars title={t("net_by_job")} color="in" items={JOBS.map((j) => ({ name: t(`biz_${j}` as Key), amount: mine.filter((m) => m.business === j).reduce((s, m) => s + signed(m), 0) }))} />}
      <Bars title={t("where_out")} color="out" items={group(outs, (m) => cat(m.category))} />
      {job === "turo" && <Bars title={t("net_by_car")} color="in" items={cars} />}
      {job === "uber" && <Bars title={t("by_week")} color="in" items={weeks} />}
      {job === "rides" && <Bars title={t("paid_to")} color="out" items={group(outs.filter((m) => m.category === "driver_pay"), (m) => m.label || t("driver"))} />}
      {job === "rides" && <Bars title={t("by_client")} color="in" items={group(mine.filter((m) => m.category === "ride"), (m) => m.label).slice(0, 5)} />}
      <section className="block">
        <h3>{t(job === "total" ? "movements" : "entries")}</h3>
        {mine.length === 0 && <p className="muted">{t("no_movements")}</p>}
        <ul className="rows">
          {(all ? mine : mine.slice(0, 8)).map((m) => (
            <li key={m.id}>
              <button type="button" className="row" onClick={() => open(m)}>
                <span className="grow">
                  <strong>{cat(m.category)}</strong>
                  <small>{[day(m.date), job === "total" && t(`biz_${m.business}` as Key), m.label].filter(Boolean).join(" · ")}</small>
                </span>
                <span className={`num ${m.kind}`}>
                  {m.kind === "in" ? "+" : "−"}
                  {money(m.amount)}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {!all && mine.length > 8 && (
          <Btn kind="soft" className="wide" onClick={() => setAll(true)}>
            {t("show_all")} ({mine.length})
          </Btn>
        )}
      </section>
      {foot}
    </Sheet>
  );
}
