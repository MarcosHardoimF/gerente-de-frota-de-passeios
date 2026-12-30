import { useState } from "react";
import { TxSheet } from "./garage";
import { useT, type Key } from "./i18n";
import { Btn, Icon, Pick, Sheet, Toggle, useAct } from "./ui";
import { money, time12, type AdminData, type Ledger, type Kind, type Me } from "../shared";

/** Everything for closing the day in one place; the daily reminder opens it. */
export function DaySheet({ d, onClose }: { d: AdminData; onClose: () => void }) {
  const { t, cat, day } = useT();
  const { act, busy } = useAct();
  const [add, setAdd] = useState<{ business: Ledger; kind: Kind } | null>(null);
  if (add)
    return (
      <TxSheet key="add" business={add.business} kind={add.kind} cars={d.vehicles.filter((v) => v.business === add.business)} x={null} car={null} date={d.today} onClose={() => setAdd(null)} />
    );
  const rides = d.rides.filter((r) => r.status === "assigned" && r.date <= d.today);
  return (
    <Sheet key="day" title={t("day_title")} onClose={onClose}>
      {(["turo", "uber", "rides"] as const).map((b) => {
        const list = d.tx.filter((x) => x.business === b && x.date === d.today && !x.auto);
        return (
          <section key={b} className="block">
            <h3>{t(`biz_${b}` as Key)}</h3>
            {list.length === 0 ? (
              <p className="muted small">{t("day_none")}</p>
            ) : (
              <ul className="rows">
                {list.map((x) => (
                  <li key={x.id} className="row">
                    <span className="grow">
                      <strong>{cat(x.category)}</strong>
                      {x.note && <small>{x.note}</small>}
                    </span>
                    <span className={`num ${x.kind}`}>
                      {x.kind === "in" ? "+" : "−"}
                      {money(x.amount_cents)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className="pair">
              <Btn kind="soft" onClick={() => setAdd({ business: b, kind: "in" })}>
                <Icon.Add /> {t("add_income")}
              </Btn>
              <Btn kind="soft" onClick={() => setAdd({ business: b, kind: "out" })}>
                <Icon.Add /> {t("add_expense")}
              </Btn>
            </div>
          </section>
        );
      })}
      {rides.length > 0 && (
        <section className="block">
          <h3>{t("day_rides")}</h3>
          <ul className="rows">
            {rides.map((r) => (
              <li key={r.id} className="row">
                <span className="grow">
                  <strong>{r.passenger}</strong>
                  <small>
                    {day(r.date)}, {time12(r.time)}
                  </small>
                </span>
                <Btn kind="soft" disabled={busy} onClick={() => act("setRideStatus", { id: r.id, status: "completed" }, t("s_completed"))}>
                  {t("day_done")}
                </Btn>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Btn className="wide" onClick={onClose}>
        {t("done")}
      </Btn>
    </Sheet>
  );
}

export function ReminderCard({ d, me, onOpen }: { d: AdminData; me: Me; onOpen: () => void }) {
  const { t } = useT();
  const { act, busy } = useAct();
  const mine = d.admins.find((x) => x.id === me.id);
  if (!mine) return null;
  const at = mine.remind_at ?? null;
  const save = (hour: number | null) => act("setReminder", { hour }, t("saved"));
  return (
    <section className="card">
      <h2>{t("remind")}</h2>
      <p className="muted">{t("remind_hint")}</p>
      <Toggle label={t("remind_on")} checked={at !== null} onChange={(on) => void (!busy && save(on ? 20 : null))} />
      {at !== null && (
        <>
          <Pick label={t("remind_time")} value={String(at)} onChange={(v) => void (!busy && save(Number(v)))}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {time12(`${h}:00`)}
              </option>
            ))}
          </Pick>
          {!mine.alerts && <p className="alert small">{t("remind_no_alerts")}</p>}
        </>
      )}
      <div className="pair">
        <Btn kind="soft" onClick={onOpen}>
          {t("day_title")}
        </Btn>
        {at !== null && !!mine.alerts && (
          <Btn kind="soft" disabled={busy} onClick={() => act("testReminder", {}, t("remind_sent"))}>
            {t("remind_test")}
          </Btn>
        )}
      </div>
    </section>
  );
}
