import { useState } from "react";
import type { Tab } from "./admin";
import { useT, type Key } from "./i18n";
import { Chart, Legend, JobSheet, JOBS, MiniChart, sixMonths, type Job } from "./job";
import { RideCard } from "./rides";
import { Btn, Icon, MonthNav } from "./ui";
import { dueAmount, money, movements, sum, type AdminData, type Ledger } from "../shared";

const ICONS: Record<Ledger, keyof typeof Icon> = { turo: "Car", rides: "Route", uber: "Taxi" };

export function Dashboard({ d, month, setMonth, go, openDay }: { d: AdminData; month: string; setMonth: (m: string) => void; go: (t: Tab, ride?: string) => void; openDay: () => void }) {
  const { t } = useT();
  const [job, setJob] = useState<Job | null>(null);
  const moves = movements(d);
  const mine = moves.filter((m) => m.date.startsWith(month));
  const total = sum(mine);
  const noDriver = d.rides.filter((r) => r.status === "open").length;
  const toComplete = d.rides.filter((r) => r.status === "assigned" && r.date < d.today).length;
  const unsettled = d.rides.filter((r) => r.status === "completed" && !r.settled_at && dueAmount(r) > 0).length;
  const next = d.rides.filter((r) => (r.status === "open" || r.status === "assigned") && r.date >= d.today).slice(0, 3);
  const attention = (
    [
      [noDriver, "no_driver"],
      [toComplete, "to_complete"],
      [unsettled, "to_settle"],
    ] as const
  ).filter(([n]) => n > 0);
  return (
    <>
      <MonthNav month={month} setMonth={setMonth} />
      <section className="card">
        <div className="hero">
          <h1>
            {t("net_total")}
            {month === d.today.slice(0, 7) && <small> {t("in_progress")}</small>}
          </h1>
          <p className="big">{money(total.in - total.out)}</p>
        </div>
        <Legend />
        <Chart key={month} data={sixMonths(moves, month, "total")} />
        <Btn kind="soft" onClick={() => setJob("total")}>
          {t("total_more")}
        </Btn>
      </section>

      <Btn className="wide" onClick={openDay}>
        <Icon.Edit /> {t("day_title")}
      </Btn>

      {attention.length > 0 && (
        <button type="button" className="attention" onClick={() => go("rides")}>
          <span>
            <strong>{t("attention")}</strong>
            {attention.map(([n, k]) => (
              <span key={k}>
                {n} {t((n === 1 ? `${k}_1` : k) as Key)}
              </span>
            ))}
          </span>
          <Icon.Right />
        </button>
      )}

      {JOBS.map((j) => {
        const v = sum(mine.filter((m) => m.business === j));
        const I = Icon[ICONS[j]];
        return (
          <button key={j} type="button" className="card job-card" onClick={() => setJob(j)}>
            <span>
              <span className="job-name">
                <I /> {t(`biz_${j}` as Key)}
              </span>
              <strong className="job-net num">{money(v.in - v.out)}</strong>
              <small className="num">
                +{money(v.in)} &nbsp; −{money(v.out)}
              </small>
            </span>
            <MiniChart data={sixMonths(moves, month, j)} />
          </button>
        );
      })}

      {next.length > 0 && (
        <section className="stack">
          <h2>{t("next_rides")}</h2>
          {next.map((r) => (
            <RideCard key={r.id} r={r} d={d} onOpen={() => go("rides", r.id)} />
          ))}
        </section>
      )}
      {job && <JobSheet job={job} d={d} month={month} go={go} onClose={() => setJob(null)} />}
    </>
  );
}
