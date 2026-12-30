import { useRef, useState } from "react";
import { Stats } from "./job";
import { useT } from "./i18n";
import { Btn, ConfirmBtn, Empty, Field, Form, Icon, MoneyField, MonthNav, photoToJpeg, Pick, Seg, Sheet, Toggle, useAct, useToast } from "./ui";
import { CATEGORIES, money, parseMoney, sum, type AdminData, type Business, type Kind, type Ledger, type Tx, type Vehicle } from "../shared";

const totals = (list: Tx[]) => sum(list.map((x) => ({ kind: x.kind, amount: x.amount_cents })));
const show = (c: number) => (c ? (c / 100).toFixed(c % 100 ? 2 : 0) : "");

/** Turo and Uber share this screen: cars on top, money in and out below. */
export function Garage({ business, d, month, setMonth }: { business: Business; d: AdminData; month: string; setMonth: (m: string) => void }) {
  const { t, cat, day } = useT();
  const [sel, setSel] = useState<string | null>(null);
  const [car, setCar] = useState<Vehicle | "new" | null>(null);
  const [entry, setEntry] = useState<Tx | Kind | null>(null);
  const cars = d.vehicles.filter((v) => v.business === business);
  const tx = d.tx.filter((x) => x.business === business && x.date.startsWith(month));
  const list = sel ? tx.filter((x) => x.vehicle_id === sel) : tx;
  const chosen = cars.find((v) => v.id === sel);
  return (
    <>
      <header className="title">
        <h1>{t(business === "turo" ? "biz_turo" : "biz_uber")}</h1>
        <Btn kind="soft" onClick={() => setCar("new")}>
          <Icon.Add /> {t("add_car")}
        </Btn>
      </header>
      <MonthNav month={month} setMonth={setMonth} />
      {cars.length === 0 ? (
        <Empty title={t("no_cars")} hint={t("no_cars_hint")}>
          <Btn onClick={() => setCar("new")}>{t("add_car")}</Btn>
        </Empty>
      ) : (
        <div className="cars">
          {cars.map((v) => {
            const s = totals(tx.filter((x) => x.vehicle_id === v.id));
            return (
              <button key={v.id} type="button" className="car" aria-pressed={sel === v.id} data-off={!v.active || undefined} onClick={() => setSel(sel === v.id ? null : v.id)}>
                <span className="car-photo">{v.image_id ? <img src={`/api/img/${v.image_id}`} alt="" loading="lazy" /> : <Icon.Car />}</span>
                <span className="car-info">
                  <strong>
                    {v.name} {v.year}
                  </strong>
                  <small>{[v.plate, !v.active && t("inactive")].filter(Boolean).join(" · ") || "\u00a0"}</small>
                  <span className="car-net">
                    <b>{money(s.in - s.out)}</b>
                    <small>
                      +{money(s.in)} &nbsp;−{money(s.out)}
                    </small>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
      <section className="card">
        <div className="card-head">
          <h2>{chosen ? chosen.name : t("all_cars")}</h2>
          {chosen && (
            <Btn kind="text" onClick={() => setCar(chosen)}>
              <Icon.Edit /> {t("edit_car")}
            </Btn>
          )}
        </div>
        <Stats v={totals(list)} />
        <div className="pair">
          <Btn onClick={() => setEntry("in")}>{t("add_income")}</Btn>
          <Btn kind="soft" onClick={() => setEntry("out")}>
            {t("add_expense")}
          </Btn>
        </div>
      </section>
      <section className="card">
        <h2>{t("entries")}</h2>
        {list.length === 0 && <p className="muted">{t("no_entries")}</p>}
        <ul className="rows">
          {list.map((x) => (
            <li key={x.id}>
              <button type="button" className="row" onClick={() => setEntry(x)}>
                <span className="grow">
                  <strong>{cat(x.category)}</strong>
                  <small>
                    {[day(x.date), !sel && cars.find((v) => v.id === x.vehicle_id)?.name, x.note, x.auto ? t("automatic") : ""].filter(Boolean).join(" · ")}
                  </small>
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
      {car && <CarSheet business={business} v={car === "new" ? null : car} onClose={() => setCar(null)} />}
      {entry && (
        <TxSheet
          business={business}
          cars={cars}
          x={typeof entry === "string" ? null : entry}
          kind={typeof entry === "string" ? entry : entry.kind}
          car={sel ?? (cars.filter((v) => v.active).length === 1 ? cars.find((v) => v.active)!.id : null)}
          date={d.today.startsWith(month) ? d.today : `${month}-01`}
          onClose={() => setEntry(null)}
        />
      )}
    </>
  );
}

function CarSheet({ business, v, onClose }: { business: Business; v: Vehicle | null; onClose: () => void }) {
  const { t } = useT();
  const { act, busy } = useAct();
  const toast = useToast();
  const [f, setF] = useState({
    name: v?.name ?? "",
    year: v?.year ?? "",
    plate: v?.plate ?? "",
    payment: show(v?.payment_cents ?? 0),
    insurance: show(v?.insurance_cents ?? 0),
    due: String(v?.due_day ?? 1),
    active: v ? !!v.active : true,
    image: null as string | null,
  });
  const set = (k: keyof typeof f) => (x: string | boolean) => setF((o) => ({ ...o, [k]: x }));
  const preview = f.image ?? (v?.image_id ? `/api/img/${v.image_id}` : null);
  return (
    <Sheet title={t(v ? "edit_car" : "add_car")} onClose={onClose}>
      <Form
        busy={busy}
        label={t("save")}
        onSubmit={async () => {
          const ok = await act(
            "saveVehicle",
            {
              id: v?.id ?? null,
              business,
              name: f.name,
              year: f.year,
              plate: f.plate,
              payment_cents: parseMoney(f.payment) ?? 0,
              insurance_cents: parseMoney(f.insurance) ?? 0,
              due_day: Number(f.due),
              active: f.active,
              image: f.image,
            },
            t("saved"),
          );
          if (ok) onClose();
        }}
      >
        <label className="photo-pick">
          {preview ? <img src={preview} alt="" /> : <Icon.Photo />}
          <span>{t(preview ? "change_photo" : "add_photo")}</span>
          <input
            type="file"
            accept="image/*"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) photoToJpeg(file).then(set("image"), () => toast(t("e_bad_image"), true));
            }}
          />
        </label>
        <Field label={t("car_name")} value={f.name} onChange={set("name")} required maxLength={80} placeholder="Toyota Corolla" />
        <div className="pair">
          <Field label={t("year")} value={f.year} onChange={set("year")} inputMode="numeric" maxLength={4} />
          <Field label={t("plate")} value={f.plate} onChange={set("plate")} maxLength={20} autoCapitalize="characters" autoCorrect="off" />
        </div>
        <div className="pair">
          <MoneyField label={t("monthly_payment")} value={f.payment} onChange={set("payment")} />
          <MoneyField label={t("monthly_insurance")} value={f.insurance} onChange={set("insurance")} />
        </div>
        <Field label={t("due_day")} hint={t("monthly_hint")} value={f.due} onChange={set("due")} required inputMode="numeric" pattern="0?[1-9]|1\d|2[0-8]" />
        {v && <Toggle label={t("active_car")} checked={f.active} onChange={set("active")} />}
      </Form>
    </Sheet>
  );
}

export function TxSheet({ business, cars, x, kind: k0, car, date, note = "", onClose }: { business: Ledger; cars: Vehicle[]; x: Tx | null; kind: Kind; car: string | null; date: string; note?: string; onClose: () => void }) {
  const { t, cat } = useT();
  const form = useRef<HTMLDivElement>(null);
  const { act, busy } = useAct();
  const [kind, setKind] = useState<Kind>(k0);
  const usable = cars.filter((v) => v.active);
  const [f, setF] = useState({
    amount: show(x?.amount_cents ?? 0),
    category: x?.category ?? CATEGORIES[business][k0][0],
    // With a single car there is nothing to choose.
    vehicle: x ? (x.vehicle_id ?? "") : (car ?? (usable.length === 1 ? usable[0].id : "")),
    date: x?.date ?? date,
    note: x?.note ?? note,
  });
  const set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  return (
    <Sheet title={t(x ? "edit_entry" : kind === "in" ? "add_income" : "add_expense")} onClose={onClose}>
      <div ref={form}>
      <Form
        busy={busy}
        label={t("save")}
        again={x ? undefined : t("save_again")}
        onSubmit={async (again) => {
          const ok = await act(
            "saveTx",
            {
              id: x?.id ?? null,
              business,
              vehicle_id: f.vehicle || null,
              kind,
              category: f.category,
              amount_cents: parseMoney(f.amount) ?? 0,
              date: f.date,
              note: f.note,
            },
            t("saved"),
          );
          if (!ok) return;
          if (!again) return onClose();
          setF((o) => ({ ...o, amount: "", note: "" }));
          form.current?.querySelector("input")?.focus();
        }}
      >
        <Seg<Kind>
          label={t("category")}
          value={kind}
          onChange={(v) => {
            setKind(v);
            set("category")(CATEGORIES[business][v][0]);
          }}
          options={[
            { value: "in", label: t("income") },
            { value: "out", label: t("expenses") },
          ]}
        />
        <MoneyField label={t("amount")} value={f.amount} onChange={set("amount")} required />
        <Pick label={t("category")} value={f.category} onChange={set("category")}>
          {CATEGORIES[business][kind].map((c) => (
            <option key={c} value={c}>
              {cat(c)}
            </option>
          ))}
        </Pick>
        {business !== "rides" && <Pick label={t("car")} value={f.vehicle} onChange={set("vehicle")}>
          <option value="">{t("no_car")}</option>
          {cars
            .filter((v) => v.active || v.id === f.vehicle)
            .map((v) => (
              <option key={v.id} value={v.id}>
                {[v.name, v.year, v.plate].filter(Boolean).join(" ")}
              </option>
            ))}
        </Pick>}
        <Field label={t("date")} type="date" value={f.date} onChange={set("date")} required />
        <Field label={t("note")} value={f.note} onChange={set("note")} maxLength={200} />
      </Form>
      </div>
      {x && (
        <ConfirmBtn
          confirm={t("confirm_delete")}
          disabled={busy}
          onConfirm={async () => {
            if (await act("deleteTx", { id: x.id }, t("deleted"))) onClose();
          }}
        >
          {t("delete")}
        </ConfirmBtn>
      )}
    </Sheet>
  );
}
