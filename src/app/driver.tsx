import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Alerts } from "./alerts";
import { nowMonth, TabBar } from "./admin";
import { TopBar } from "./auth";
import { useT } from "./i18n";
import { AccountCard } from "./more";
import { Trip } from "./rides";
import { Btn, ConfirmBtn, Empty, Icon, mapLink, MonthNav, rpc, telLink, useAct } from "./ui";
import { money, type DriverData, type DriverRide, type Me } from "../shared";

type Tab = "rides" | "earnings" | "account";

export function DriverApp({ me }: { me: Me }) {
  const { t } = useT();
  const [tab, setTab] = useState<Tab>("rides");
  const q = useQuery({ queryKey: ["driver"], queryFn: () => rpc<DriverData>("driverData"), refetchInterval: 15_000 });
  const d = q.data;
  const offers = d?.rides.filter((r) => r.offered) ?? [];
  const mine = d?.rides.filter((r) => !r.offered && (r.status === "assigned" || r.status === "cancelled")) ?? [];
  return (
    <div className="shell">
      <TabBar<Tab>
        driver
        tabs={[
          { id: "rides", icon: "Route" },
          { id: "earnings", icon: "Payments" },
          { id: "account", icon: "Account" },
        ]}
        tab={tab}
        setTab={(x) => {
          setTab(x);
          window.scrollTo(0, 0);
        }}
        badge={{ rides: offers.length }}
      />
      <main className="page">
        <TopBar driver />
        {q.isError && (
          <div className="alert" role="alert">
            {t("offline")}
          </div>
        )}
        {tab === "rides" && <Alerts ask={me.id} card />}
        {tab === "account" ? (
          <>
            <header className="title">
              <h1>{t("account")}</h1>
            </header>
            <AccountCard me={me} />
          </>
        ) : !d ? (
          !q.isError && <div className="skeleton" aria-label={t("loading")} />
        ) : tab === "earnings" ? (
          <Earnings d={d} />
        ) : offers.length + mine.length === 0 ? (
          <Empty title={t("no_rides")} hint={t("no_rides_hint")} />
        ) : (
          <>
            {offers.length > 0 && (
              <section className="stack">
                <h1>{t("new_offers")}</h1>
                {offers.map((r) => (
                  <Job key={r.id} r={r} today={d.today} />
                ))}
              </section>
            )}
            {mine.length > 0 && (
              <section className="stack">
                <h1>{t("your_rides")}</h1>
                {mine.map((r) => (
                  <Job key={r.id} r={r} today={d.today} />
                ))}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function Job({ r, today }: { r: DriverRide; today: string }) {
  const { t, dayLong, time } = useT();
  const { act, busy } = useAct();
  const off = r.status === "cancelled";
  return (
    <article className="job" data-off={off || undefined}>
      <header>
        <p className="when">
          {r.date === today && <b>{t("today")}, </b>}
          {dayLong(r.date)}
        </p>
        <p className="clock">{time(r.time)}</p>
        {off && <span className="chip s-cancelled">{t("s_cancelled")}</span>}
      </header>
      {!off && (
        <div className={r.collect ? "pay pay-collect" : "pay"}>
          <div>
            <strong>
              {r.collect ? t("d_collect") : t("d_nocollect")}
              {r.collect_cents !== null && ` ${money(r.collect_cents)}`}
            </strong>
            <span>
              {r.collect ? [r.plus_tip && t("d_tip"), `${t("d_commission")} ${money(r.commission_cents ?? 0)}`].filter(Boolean).join(". ") : t("d_nocollect_sub")}
            </span>
          </div>
          <div className="earn">
            <span>{t("you_earn")}</span>
            <strong>{money(r.driver_cents)}</strong>
          </div>
        </div>
      )}
      <div className="job-body">
        {r.passenger && <p className="who">{r.passenger}</p>}
        <Trip from={r.pickup} to={r.dropoff} note={r.pickup_note} />
        <p>
          {r.pax} {t(r.pax === 1 ? "one_person" : "people")}
          {r.notes && `. ${r.notes}`}
        </p>
        {r.offered && <p className="muted small">{t("phone_after")}</p>}
      </div>
      {r.offered ? (
        <div className="pair wide-left">
          <Btn disabled={busy} onClick={() => act("acceptRide", { id: r.id, rev: r.rev }, t("accepted_toast"))}>
            {t("accept")}
          </Btn>
          <ConfirmBtn kind="soft" disabled={busy} confirm={t("confirm_decline")} onConfirm={() => act("declineRide", { id: r.id })}>
            {t("decline")}
          </ConfirmBtn>
        </div>
      ) : (
        !off && (
          <>
            <div className="pair">
              {r.phone && (
                <a className="btn btn-soft" href={telLink(r.phone)}>
                  <Icon.Call /> {t("call")}
                </a>
              )}
              <a className="btn btn-soft" href={mapLink(r.pickup)} target="_blank" rel="noreferrer">
                <Icon.Directions /> {t("from")}
              </a>
              <a className="btn btn-soft" href={mapLink(r.dropoff)} target="_blank" rel="noreferrer">
                <Icon.Directions /> {t("to")}
              </a>
            </div>
            {r.date <= today && (
              <ConfirmBtn kind="main" disabled={busy} confirm={t("confirm_complete")} onConfirm={() => act("completeRide", { id: r.id }, t("completed_toast"))}>
                {t("complete")}
              </ConfirmBtn>
            )}
          </>
        )
      )}
    </article>
  );
}

function Earnings({ d }: { d: DriverData }) {
  const { t, day } = useT();
  const [month, setMonth] = useState(nowMonth);
  const done = d.rides.filter((r) => r.status === "completed");
  const list = done.filter((r) => r.date.startsWith(month)).reverse();
  const open = done.filter((r) => !r.settled);
  const receive = open.reduce((s, r) => s + (r.collect ? 0 : r.driver_cents), 0);
  const pass = open.reduce((s, r) => s + (r.commission_cents ?? 0), 0);
  return (
    <>
      <MonthNav month={month} setMonth={setMonth} />
      <section className="hero">
        <h1>{t("earned_month")}</h1>
        <p className="big">{money(list.reduce((s, r) => s + r.driver_cents, 0))}</p>
      </section>
      <section className="card">
        <h2>{t("balance")}</h2>
        <dl className="split">
          <div>
            <dt>{t("you_receive")}</dt>
            <dd>{money(receive)}</dd>
          </div>
          <div>
            <dt>{t("you_pass")}</dt>
            <dd>{money(pass)}</dd>
          </div>
        </dl>
      </section>
      <section className="card">
        <h2>{t("history")}</h2>
        {list.length === 0 && <p className="muted">{t("no_history")}</p>}
        <ul className="rows">
          {list.map((r) => (
            <li key={r.id} className="row">
              <span className="grow">
                <strong>{r.dropoff}</strong>
                <small>
                  {day(r.date)} · {r.passenger}
                </small>
              </span>
              <span className="num in">+{money(r.driver_cents)}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
