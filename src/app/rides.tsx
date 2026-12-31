import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { loadCalendar, searchEvents } from "./calendar";
import { TxSheet } from "./garage";
import { useT, type Key } from "./i18n";
import { Area, Btn, ConfirmBtn, CopyBtn, Empty, Field, Form, Icon, MoneyField, MonthNav, Seg, Sheet, telLink, Toggle, useAct, MessageLinks, rpc, useToast } from "./ui";
import { dispatchText, driverShare, dueAmount, missingPay, money, parseMoney, readEvent, type AdminData, type CalendarEvent, type PastRide, type Ride, type Tx } from "../shared";

const show = (c: number) => (c / 100).toFixed(c % 100 ? 2 : 0);

function useStatus(r: Ride, d: AdminData) {
  const offers = d.offers.filter((o) => o.ride_id === r.id);
  const waiting = offers.some((o) => o.status === "offered");
  const key = r.status === "open" && waiting ? "offered" : r.status;
  return { key, offers };
}

const whoDrives = (r: Ride, d: AdminData) => (r.self_drive ? d.admins : d.drivers).find((x) => x.id === r.driver_id);

export function RideCard({ r, d, onOpen }: { r: Ride; d: AdminData; onOpen: () => void }) {
  const { t, day, time } = useT();
  const { key } = useStatus(r, d);
  const driver = whoDrives(r, d);
  const late = r.date < d.today && (r.status === "open" || r.status === "assigned");
  return (
    <button type="button" className="ride" onClick={onOpen}>
      <span className="ride-top">
        <strong>
          {r.date === d.today ? t("today") : day(r.date)}, {time(r.time)}
          {late && <em> {t("late")}</em>}
        </strong>
        <span className={`chip s-${key}`}>{t(`s_${key}` as Key)}</span>
      </span>
      <span className="ride-name">
        {r.passenger}
        {driver && <small> · {driver.name}</small>}
      </span>
      <Trip from={r.pickup} to={r.dropoff} />
      <span className="ride-money">
        {!r.self_drive && <span>{r.collect ? `${t("collect")} ${money(r.total_cents)}` : t("prepaid")}</span>}
        <span>
          {!r.self_drive && `${t("driver_gets")} ${money(r.driver_cents)} · `}
          {t("you_keep")} <b>{money(r.total_cents - driverShare(r))}</b>
        </span>
      </span>
    </button>
  );
}

export function Trip({ from, to, note }: { from: string; to: string; note?: string }) {
  return (
    <span className="trip">
      <span>
        {from}
        {note && <small>{note}</small>}
      </span>
      <span>{to}</span>
    </span>
  );
}

export function Rides({ d, month, setMonth, start }: { start: string | null; d: AdminData; month: string; setMonth: (m: string) => void }) {
  const { t, cat, day } = useT();
  const [view, setView] = useState<"upcoming" | "settle" | "history">("upcoming");
  const [open, setOpen] = useState<string | null>(start);
  const [entry, setEntry] = useState<Tx | "new" | null>(null);
  const [edit, setEdit] = useState<Ride | "new" | null>(null);
  const upcoming = d.rides.filter((r) => r.status === "open" || r.status === "assigned");
  const settle = d.rides.filter((r) => r.status === "completed" && !r.settled_at && dueAmount(r) > 0);
  const history = d.rides.filter((r) => (r.status === "completed" || r.status === "cancelled") && r.date.startsWith(month)).reverse();
  const costs = d.tx.filter((x) => x.business === "rides" && x.date.startsWith(month));
  const current = d.rides.find((r) => r.id === open);
  const list = view === "upcoming" ? upcoming : history;
  return (
    <>
      <header className="title">
        <h1>{t("biz_rides")}</h1>
        <Btn onClick={() => setEdit("new")}>
          <Icon.Add /> {t("new_ride")}
        </Btn>
      </header>
      <Seg
        label={t("rides")}
        value={view}
        onChange={setView}
        options={[
          { value: "upcoming", label: t("upcoming"), count: upcoming.length },
          { value: "settle", label: t("settle"), count: settle.length },
          { value: "history", label: t("history") },
        ]}
      />
      {view === "history" && <MonthNav month={month} setMonth={setMonth} />}
      {view === "settle" ? (
        <SettleList rides={settle} d={d} onOpen={setOpen} />
      ) : list.length === 0 ? (
        <Empty title={t(view === "upcoming" ? "no_upcoming" : "no_history")}>{view === "upcoming" && <Btn onClick={() => setEdit("new")}>{t("new_ride")}</Btn>}</Empty>
      ) : (
        <div className="stack">
          {list.map((r) => (
            <RideCard key={r.id} r={r} d={d} onOpen={() => setOpen(r.id)} />
          ))}
        </div>
      )}
      {view === "history" && (
        <section className="card">
          <div className="card-head">
            <h2>{t("ride_costs")}</h2>
            <Btn kind="soft" onClick={() => setEntry("new")}>
              <Icon.Add /> {t("add")}
            </Btn>
          </div>
          {costs.length === 0 && <p className="muted">{t("ride_costs_hint")}</p>}
          <ul className="rows">
            {costs.map((x) => (
              <li key={x.id}>
                <button type="button" className="row" onClick={() => setEntry(x)}>
                  <span className="grow">
                    <strong>{cat(x.category)}</strong>
                    <small>{[day(x.date), x.note].filter(Boolean).join(" · ")}</small>
                  </span>
                  <span className={`num ${x.kind}`}>
                    {x.kind === "in" ? "+" : "−"}
                    {money(x.amount_cents)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {entry && (
        <TxSheet business="rides" cars={[]} x={entry === "new" ? null : entry} kind={entry === "new" ? "out" : entry.kind} car={null} date={d.today.startsWith(month) ? d.today : `${month}-01`} onClose={() => setEntry(null)} />
      )}
      {current && !edit && <RideSheet r={current} d={d} onClose={() => setOpen(null)} onEdit={() => setEdit(current)} />}
      {edit && (
        <RideForm
          r={edit === "new" ? null : edit}
          today={d.today}
          onClose={() => setEdit(null)}
          onSaved={(rid) => {
            setEdit(null);
            setView("upcoming");
            setOpen(rid);
          }}
        />
      )}
    </>
  );
}

function SettleList({ rides, d, onOpen }: { rides: Ride[]; d: AdminData; onOpen: (id: string) => void }) {
  const { t, day } = useT();
  const { act, busy } = useAct();
  if (rides.length === 0) return <Empty title={t("no_settle")} />;
  const ids = [...new Set(rides.map((r) => r.driver_id))];
  return (
    <div className="stack">
      {ids.map((did) => {
        const list = rides.filter((r) => r.driver_id === did);
        const name = d.drivers.find((x) => x.id === did)?.name ?? t("driver");
        // Positive: the driver holds commission. Negative: the driver is still to be paid.
        const net = list.reduce((s, r) => s + (r.collect ? 1 : -1) * dueAmount(r), 0);
        return (
          <section key={did} className="card">
            <div className="card-head">
              <h2>{net >= 0 ? `${name} ${net ? t("owes_you") : ""}` : `${t("you_owe")} ${name}`}</h2>
              <strong className="num">{net ? money(Math.abs(net)) : t("even")}</strong>
            </div>
            <ul className="rows">
              {list.map((r) => (
                <li key={r.id}>
                  <button type="button" className="row" onClick={() => onOpen(r.id)}>
                    <span className="grow">
                      <strong>{r.passenger}</strong>
                      <small>
                        {day(r.date)} · {t(r.collect ? "my_commission" : "pay_driver")}
                      </small>
                    </span>
                    <span className="num">
                      {r.collect ? "+" : "−"}
                      {money(dueAmount(r))}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <ConfirmBtn kind="soft" disabled={busy} confirm={t("confirm_settle")} onConfirm={() => act("settleRides", { ids: list.map((r) => r.id), settled: true }, t("settled"))}>
              {t("settle_all")}
            </ConfirmBtn>
          </section>
        );
      })}
    </div>
  );
}

function RideSheet({ r, d, onClose, onEdit }: { r: Ride; d: AdminData; onClose: () => void; onEdit: () => void }) {
  const { t, dayLong, time } = useT();
  const { act, busy } = useAct();
  const { key, offers } = useStatus(r, d);
  const driver = whoDrives(r, d);
  const [cost, setCost] = useState(false);
  const active = d.drivers.filter((x) => x.active);
  const status = (s: string, msg?: string) => act("setRideStatus", { id: r.id, status: s }, msg);
  if (cost) return <TxSheet key="cost" business="rides" cars={[]} x={null} kind="out" car={null} date={r.date <= d.today ? r.date : d.today} note={r.passenger} onClose={() => setCost(false)} />;
  return (
    <Sheet key="ride" title={r.passenger} onClose={onClose}>
      <div className="ride-detail">
        <span className={`chip s-${key}`}>{t(`s_${key}` as Key)}</span>
        <p className="when">
          {dayLong(r.date)}, {time(r.time)}
        </p>
        <Trip from={r.pickup} to={r.dropoff} note={r.pickup_note} />
        <p>
          {r.pax} {t(r.pax === 1 ? "one_person" : "people")}
          {r.notes && `. ${r.notes}`}
        </p>
        {r.private_note && (
          <p className="muted small">
            {t("private_note")}: {r.private_note}
          </p>
        )}
        <dl className="split">
          <div>
            <dt>{r.collect && !r.self_drive ? `${t("collect")}${r.plus_tip ? ` (${t("d_tip")})` : ""}` : t("client_paid")}</dt>
            <dd>{money(r.total_cents)}</dd>
          </div>
          {!r.self_drive && (
            <div>
              <dt>{t("driver_gets")}</dt>
              <dd>{money(r.driver_cents)}</dd>
            </div>
          )}
          <div>
            <dt>{t("you_keep")}</dt>
            <dd>{money(r.total_cents - driverShare(r))}</dd>
          </div>
        </dl>
        <div className="pair">
          {r.phone && (
            <a className="btn btn-soft" href={telLink(r.phone)}>
              <Icon.Call /> {t("call")}
            </a>
          )}
          {r.status !== "cancelled" && (
            <Btn kind="soft" onClick={onEdit}>
              <Icon.Edit /> {t("edit_ride")}
            </Btn>
          )}
        </div>
      </div>

      {r.status === "open" && (
        <section className="block">
          <Btn kind="soft" className="wide" disabled={busy} onClick={() => act("driveMyself", { id: r.id }, t("s_assigned"))}>
            <Icon.Car /> {t("drive_myself")}
          </Btn>
          <h3>{t("send_to")}</h3>
          {missingPay(r) && <p className="alert small">{t("missing_pay")}</p>}
          {active.length === 0 ? (
            <p className="muted">{t("no_drivers")}</p>
          ) : (
            <>
              <p className="muted small">{t("send_hint")}</p>
              <ul className="rows">
                {active.map((x) => {
                  const o = offers.find((y) => y.driver_id === x.id);
                  const sent = o?.status === "offered";
                  return (
                    <li key={x.id} className="offer">
                      <strong>{x.name}</strong>
                      <small className="muted">{[o ? t(`o_${o.status}` as Key) : x.vehicle, !x.phone && t("no_phone")].filter(Boolean).join(" · ")}</small>
                      <span className="offer-acts">
                        <MessageLinks
                          phone={x.phone}
                          text={dispatchText(r, { full: false, bold: false })}
                          whatsapp={dispatchText(r, { full: false, bold: true })}
                          onSend={() => !sent && void act("offerRide", { id: r.id, driver_ids: [x.id] })}
                        />
                        <Btn kind={sent ? "main" : "soft"} disabled={busy} onClick={() => act("assignRide", { id: r.id, driver_id: x.id }, t("s_assigned"))}>
                          {t("mark_accepted")}
                        </Btn>
                        {sent && (
                          <Btn kind="text" disabled={busy} onClick={() => act("withdrawOffer", { id: r.id, driver_id: x.id })}>
                            {t("withdraw")}
                          </Btn>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <CopyBtn text={dispatchText(r, { full: false, bold: false })} label="copy_msg" />
            </>
          )}
        </section>
      )}

      {driver && r.status !== "cancelled" && (
        <section className="block">
          <h3>
            {r.self_drive ? `${t("drives")}: ${driver.name}` : `${t("driver")}: ${driver.name}`}
          </h3>
          {r.status === "assigned" && !r.self_drive && <p className="muted small">{t("send_full_hint")}</p>}
          {!r.self_drive && <div className="pair wrap">
            {r.status === "assigned" && (
              <MessageLinks phone={driver.phone} text={dispatchText(r, { full: true, bold: false })} whatsapp={dispatchText(r, { full: true, bold: true })} />
            )}
            {r.status === "assigned" && <CopyBtn text={dispatchText(r, { full: true, bold: false })} label="copy_msg" />}
          </div>}
          {r.status === "assigned" && (
            <Btn className="wide" disabled={busy} onClick={() => status("completed", t("s_completed"))}>
              {t("mark_done")}
            </Btn>
          )}
          {r.status === "completed" && dueAmount(r) > 0 && (
            <Btn className="wide" kind={r.settled_at ? "soft" : "main"} disabled={busy} onClick={() => act("settleRides", { ids: [r.id], settled: !r.settled_at }, r.settled_at ? undefined : t("settled"))}>
              {r.settled_at ? `${t("settled")}. ${t("undo_settle")}` : `${t(r.collect ? "got_commission" : "paid_driver")}: ${money(dueAmount(r))}`}
            </Btn>
          )}
        </section>
      )}

      {(r.status === "assigned" || r.status === "completed") && (
        <Btn kind="soft" className="wide" onClick={() => setCost(true)}>
          <Icon.Add /> {t("add_ride_cost")}
        </Btn>
      )}
      <div className="foot-acts">
        {r.status === "completed" && !r.settled_at && (
          <Btn kind="text" disabled={busy} onClick={() => status("assigned")}>
            {t("undo_done")}
          </Btn>
        )}
        {(r.status === "assigned" || r.status === "cancelled") && (
          <ConfirmBtn disabled={busy} confirm={t("confirm_reopen")} onConfirm={() => status("open")}>
            {t(r.status === "assigned" ? "reopen" : "reopen_cancelled")}
          </ConfirmBtn>
        )}
        {(r.status === "open" || r.status === "assigned") && (
          <ConfirmBtn disabled={busy} confirm={t("confirm_cancel")} onConfirm={() => status("cancelled", t("s_cancelled"))}>
            {t("cancel_ride")}
          </ConfirmBtn>
        )}
      </div>
    </Sheet>
  );
}

/** Earlier rides and calendar events of clients whose name or phone matches what is being typed. */
function PastRides({ q, onPick, onEvent }: { q: string; onPick: (r: Ride) => void; onEvent: (e: CalendarEvent) => void }) {
  const { t, err, day, time } = useT();
  const [term, setTerm] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setTerm(q.trim()), 350);
    return () => clearTimeout(id);
  }, [q]);
  const { data } = useQuery({
    queryKey: ["past", term],
    queryFn: () => rpc<PastRide[]>("pastRides", { q: term }),
    enabled: term.length >= 2,
    placeholderData: (old) => old,
  });
  const linked = !!useQuery({ queryKey: ["calendar"], queryFn: () => rpc<{ name: string | null }>("calendar"), staleTime: 60_000 }).data?.name;
  const cal = useQuery({ queryKey: ["calendar", "events"], queryFn: loadCalendar, enabled: linked, staleTime: 300_000, retry: false });
  const events = useMemo(() => (cal.data && term.length >= 2 ? searchEvents(cal.data, term) : []), [cal.data, term]);
  if (q.trim().length < 2) return null;
  const note = !linked || term.length < 2 ? null : cal.isError ? err(cal.error.message) : cal.isPending ? t("cal_searching") : events.length ? null : t("cal_none");
  return (
    <>
    {!!data?.length && <ul className="past" aria-label={t("past_rides")}>
      {data.map((r) => (
        <li key={r.id}>
          <button type="button" onClick={() => onPick(r)}>
            <strong>{r.passenger}</strong>
            <span>
              {r.pickup} → {r.dropoff}
            </span>
            <small>{[day(r.date), money(r.total_cents), r.times > 1 && `${r.times}×`].filter(Boolean).join(" · ")}</small>
          </button>
        </li>
      ))}
    </ul>}
    {!!events.length && <ul className="past" aria-label={t("calendar")}>
      {events.map((e) => (
        <li key={e.id}>
          <button type="button" onClick={() => onEvent(e)}>
            <strong>{e.title}</strong>
            {(e.place || e.text) && <span className="clip">{e.place || e.text}</span>}
            <small>{[t("calendar"), e.date && day(e.date), e.time && time(e.time)].filter(Boolean).join(" · ")}</small>
          </button>
        </li>
      ))}
    </ul>}
    {note && <p className="muted small">{note}</p>}
    </>
  );
}

function RideForm({ r, today, onClose, onSaved }: { r: Ride | null; today: string; onClose: () => void; onSaved: (id: string) => void }) {
  const { t } = useT();
  const { act, busy } = useAct();
  const toast = useToast();
  const [collect, setCollect] = useState(r ? !!r.collect : false);
  const [tip, setTip] = useState(r ? !!r.plus_tip : true);
  const [self, setSelf] = useState(!!r?.self_drive);
  const [f, setF] = useState({
    date: r?.date ?? today,
    time: r?.time ?? "",
    passenger: r?.passenger ?? "",
    phone: r?.phone ?? "",
    pax: String(r?.pax ?? 1),
    pickup: r?.pickup ?? "",
    pickup_note: r?.pickup_note ?? "",
    dropoff: r?.dropoff ?? "",
    notes: r?.notes ?? "",
    private_note: r?.private_note ?? "",
    total: r ? show(r.total_cents) : "",
    pay: r && !r.collect ? show(r.driver_cents) : "",
    commission: r && r.collect ? show(r.total_cents - r.driver_cents) : "",
  });
  const set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  const [picked, setPicked] = useState<string | null>(null);
  const [event, setEvent] = useState<CalendarEvent | null>(null);
  const copyEvent = (e: CalendarEvent) => {
    const { collect: cash, ...x } = readEvent(e, f.passenger, today);
    setPicked(x.passenger);
    setCollect(cash);
    setEvent(e);
    setF((o) => ({ ...o, ...x, commission: "" }));
    toast(t("cal_picked"));
  };
  /** Everything from the earlier ride except the day and time. */
  const copy = (p: Ride) => {
    setEvent(null);
    setPicked(p.passenger);
    setCollect(!!p.collect);
    setSelf(!!p.self_drive);
    setTip(p.collect ? !!p.plus_tip : true);
    setF((o) => ({
      ...o,
      passenger: p.passenger,
      phone: p.phone,
      pax: String(p.pax),
      pickup: p.pickup,
      pickup_note: p.pickup_note,
      dropoff: p.dropoff,
      notes: p.notes,
      private_note: p.private_note,
      total: show(p.total_cents),
      pay: p.collect ? "" : show(p.driver_cents),
      commission: p.collect ? show(p.total_cents - p.driver_cents) : "",
    }));
    toast(t("client_copied"));
  };
  const total = parseMoney(f.total);
  const part = parseMoney(collect ? f.commission : f.pay);
  const other = total !== null && part !== null ? total - part : null;
  return (
    <Sheet title={t(r ? "edit_ride" : "new_ride")} onClose={onClose}>
      <Form
        busy={busy}
        label={t("save")}
        onSubmit={async () => {
          const { total: _t, pay: _p, commission: _c, pax, ...rest } = f;
          const saved = await act<{ id: string }>(
            "saveRide",
            {
              ...rest,
              id: r?.id ?? null,
              pax: Number(pax),
              // When an administrator drives there is no share to fill in; an existing one is kept in case a driver takes over.
              collect: self ? !!r?.collect : collect,
              plus_tip: self ? !!r?.plus_tip : tip,
              self_drive: self,
              total_cents: total ?? -1,
              driver_cents: self ? Math.min(r?.driver_cents ?? 0, total ?? 0) : collect ? (other ?? -1) : (part ?? -1),
            },
            t("saved"),
          );
          if (saved) onSaved(saved.id);
        }}
      >
        <Field label={t("passenger")} hint={r ? undefined : t("client_hint")} value={f.passenger} onChange={set("passenger")} required maxLength={80} autoComplete="off" />
        {!r && f.passenger !== picked && <PastRides q={f.passenger} onPick={copy} onEvent={copyEvent} />}
        {event && (
          <div className="original">
            <strong>{t("cal_original")}</strong>
            <p>{[event.title, event.place, event.text].filter(Boolean).join("\n")}</p>
          </div>
        )}
        <div className="pair">
          <Field label={t("date")} type="date" value={f.date} onChange={set("date")} required />
          <Field label={t("time")} type="time" value={f.time} onChange={set("time")} required />
        </div>
        <div className="pair wide-left">
          <Field label={t("phone")} type="tel" value={f.phone} onChange={set("phone")} maxLength={40} autoComplete="off" />
          <Field label={t("pax")} value={f.pax} onChange={set("pax")} required inputMode="numeric" pattern="[1-9]|[1-5]\d|60" />
        </div>
        <Field label={t("from")} value={f.pickup} onChange={set("pickup")} required maxLength={300} autoComplete="off" placeholder="FLL JetBlue 300" />
        <Field label={t("pickup_note")} value={f.pickup_note} onChange={set("pickup_note")} maxLength={200} placeholder={t("pickup_ph")} />
        <Field label={t("to")} value={f.dropoff} onChange={set("dropoff")} required maxLength={300} autoComplete="off" placeholder="MIA" />
        <Area label={t("notes_driver")} value={f.notes} onChange={set("notes")} placeholder={t("notes_ph")} />
        <fieldset>
          <legend>{t("payment")}</legend>
          {!r && <Toggle label={t("drive_myself")} checked={self} onChange={setSelf} />}
          {self ? (
            <MoneyField label={t("client_paid")} value={f.total} onChange={set("total")} required />
          ) : (
          <>
          <Seg
            label={t("payment")}
            value={collect ? "collect" : "prepaid"}
            onChange={(v) => setCollect(v === "collect")}
            options={[
              { value: "prepaid", label: t("prepaid") },
              { value: "collect", label: t("collect") },
            ]}
          />
          <div className="pair">
            <MoneyField label={t(collect ? "collect_amount" : "client_paid")} value={f.total} onChange={set("total")} required />
            {collect ? (
              <MoneyField key="c" label={t("my_commission")} value={f.commission} onChange={set("commission")} required />
            ) : (
              <MoneyField key="p" label={t("pay_driver")} value={f.pay} onChange={set("pay")} required />
            )}
          </div>
          {collect && <Toggle label={t("plus_tip")} checked={tip} onChange={setTip} />}
          {other !== null && (
            <p className="result" data-bad={other < 0 || undefined}>
              {t(collect ? "driver_gets" : "you_keep")} <strong>{money(other)}</strong>
            </p>
          )}
          </>
          )}
        </fieldset>
        <Area label={t("private_note")} max={2000} value={f.private_note} onChange={set("private_note")} />
      </Form>
    </Sheet>
  );
}
