import { useMemo, useState } from "react";
import { useT, type Key } from "./i18n";
import type { Tab } from "./admin";
import { RideCard } from "./rides";
import { Btn, Icon, MonthNav } from "./ui";
import { addMonths, money, movements, sum, type AdminData, type Totals } from "../shared";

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

function Chart({ data, month, setMonth }: { data: { ym: string; v: Totals }[]; month: string; setMonth: (m: string) => void }) {
  const { t, monthShort, month: long } = useT();
  const [peek, setPeek] = useState<string | null>(null);
  const max = Math.max(1, ...data.flatMap((x) => [x.v.in, x.v.out]));
  const shown = data.find((x) => x.ym === (peek ?? month)) ?? data[data.length - 1];
  return (
    <section className="card">
      <div className="card-head">
        <h2>{t("last6")}</h2>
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
      </div>
      <div className="chart" onPointerLeave={() => setPeek(null)}>
        {data.map((x) => (
          <button
            key={x.ym}
            type="button"
            aria-label={`${long(x.ym)}: ${t("income")} ${money(x.v.in)}, ${t("expenses")} ${money(x.v.out)}`}
            aria-pressed={x.ym === shown.ym}
            onPointerEnter={(e) => e.pointerType === "mouse" && setPeek(x.ym)}
            onFocus={() => setPeek(x.ym)}
            onBlur={() => setPeek(null)}
            onClick={() => setPeek(x.ym)}
            onDoubleClick={() => setMonth(x.ym)}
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
    </section>
  );
}

export function Dashboard({ d, month, setMonth, go }: { d: AdminData; month: string; setMonth: (m: string) => void; go: (t: Tab) => void }) {
  const { t, cat, day } = useT();
  const [all, setAll] = useState(false);
  const moves = useMemo(() => movements(d), [d]);
  const mine = moves.filter((m) => m.date.startsWith(month));
  const total = sum(mine);
  const months = Array.from({ length: 6 }, (_, i) => addMonths(month, i - 5)).map((ym) => ({
    ym,
    v: sum(moves.filter((m) => m.date.startsWith(ym))),
  }));
  const noDriver = d.rides.filter((r) => r.status === "open").length;
  const unsettled = d.rides.filter((r) => r.status === "completed" && !r.settled_at && dueAmount(r) > 0).length;
  const next = d.rides.filter((r) => (r.status === "open" || r.status === "assigned") && r.date >= d.today).slice(0, 3);
  const biz: { id: "turo" | "rides" | "uber"; tab: Tab; icon: keyof typeof Icon }[] = [
    { id: "turo", tab: "cars", icon: "Car" },
    { id: "rides", tab: "rides", icon: "Route" },
    { id: "uber", tab: "uber", icon: "Taxi" },
  ];
  return (
    <>
      <MonthNav month={month} setMonth={setMonth} />
      <section className="hero">
        <h1>
          {t("net")}
          {month === d.today.slice(0, 7) && <small> {t("in_progress")}</small>}
        </h1>
        <p className="big">{money(total.in - total.out)}</p>
        <dl className="inout">
          <div>
            <dt>
              <i className="dot in" />
              {t("income")}
            </dt>
            <dd>{money(total.in)}</dd>
          </div>
          <div>
            <dt>
              <i className="dot out" />
              {t("expenses")}
            </dt>
            <dd>{money(total.out)}</dd>
          </div>
        </dl>
      </section>

      {noDriver + unsettled > 0 && (
        <button type="button" className="attention" onClick={() => go("rides")}>
          <span>
            <strong>{t("attention")}</strong>
            {noDriver > 0 && (
              <span>
                {noDriver} {t(noDriver === 1 ? "no_driver_1" : "no_driver")}
              </span>
            )}
            {unsettled > 0 && (
              <span>
                {unsettled} {t(unsettled === 1 ? "to_settle_1" : "to_settle")}
              </span>
            )}
          </span>
          <Icon.Right />
        </button>
      )}

      <section className="card">
        <h2>{t("by_business")}</h2>
        <ul className="rows">
          {biz.map((b) => {
            const v = sum(mine.filter((m) => m.business === b.id));
            const I = Icon[b.icon];
            return (
              <li key={b.id}>
                <button type="button" className="row" onClick={() => go(b.tab)}>
                  <I />
                  <span className="grow">
                    <strong>{t(`biz_${b.id}` as Key)}</strong>
                    <small>
                      +{money(v.in)} &nbsp; −{money(v.out)}
                    </small>
                  </span>
                  <strong className="num">{money(v.in - v.out)}</strong>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <Chart data={months} month={month} setMonth={setMonth} />

      {next.length > 0 && (
        <section className="stack">
          <h2>{t("next_rides")}</h2>
          {next.map((r) => (
            <RideCard key={r.id} r={r} d={d} onOpen={() => go("rides")} />
          ))}
        </section>
      )}

      <section className="card">
        <h2>{t("movements")}</h2>
        {mine.length === 0 && <p className="muted">{t("no_movements")}</p>}
        <ul className="rows">
          {(all ? mine : mine.slice(0, 8)).map((m) => (
            <li key={m.id} className="row">
              <span className="grow">
                <strong>{cat(m.category)}</strong>
                <small>{[day(m.date), t(`biz_${m.business}` as Key), m.label].filter(Boolean).join(" · ")}</small>
              </span>
              <span className={`num ${m.kind}`}>
                {m.kind === "in" ? "+" : "−"}
                {money(m.amount)}
              </span>
            </li>
          ))}
        </ul>
        {!all && mine.length > 8 && (
          <Btn kind="soft" onClick={() => setAll(true)}>
            {t("show_all")} ({mine.length})
          </Btn>
        )}
      </section>
    </>
  );
}

/** What changes hands after the ride: the driver's pay, or the commission the driver collected. */
export const dueAmount = (r: { collect: number; total_cents: number; driver_cents: number }) =>
  r.collect ? r.total_cents - r.driver_cents : r.driver_cents;
