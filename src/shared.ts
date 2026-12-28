// Types and pure helpers used by both the server and the interface.
export type Business = "turo" | "uber";
export type Kind = "in" | "out";
export type RideStatus = "open" | "assigned" | "completed" | "cancelled";

export type Me = {
  id: string;
  role: "admin" | "driver";
  name: string;
  username: string;
  phone: string;
  must_change: number;
};
export type Driver = {
  id: string;
  name: string;
  username: string;
  phone: string;
  vehicle: string;
  active: number;
  /** 1 when at least one of their devices receives alerts. */
  alerts: number;
};
export type Vehicle = {
  id: string;
  business: Business;
  name: string;
  year: string;
  plate: string;
  payment_cents: number;
  insurance_cents: number;
  due_day: number;
  active: number;
  image_id: string | null;
};
export type Tx = {
  id: string;
  business: Business;
  vehicle_id: string | null;
  kind: Kind;
  category: string;
  amount_cents: number;
  date: string;
  note: string;
  auto: number;
};
export type Ride = {
  id: string;
  rev: string;
  date: string;
  time: string;
  passenger: string;
  phone: string;
  pax: number;
  pickup: string;
  pickup_note: string;
  dropoff: string;
  notes: string;
  private_note: string;
  collect: number;
  plus_tip: number;
  total_cents: number;
  driver_cents: number;
  status: RideStatus;
  driver_id: string | null;
  settled_at: number | null;
};
export type Offer = {
  ride_id: string;
  driver_id: string;
  status: "offered" | "accepted" | "declined";
  sent_at: number;
};
export type AdminData = {
  today: string;
  vehicles: Vehicle[];
  drivers: Driver[];
  admins: Driver[];
  tx: Tx[];
  rides: Ride[];
  offers: Offer[];
};
/** What a driver may see. `collect_cents`/`commission_cents` are null on prepaid rides. */
export type DriverRide = {
  id: string;
  rev: string;
  date: string;
  time: string;
  passenger: string | null;
  phone: string | null;
  pax: number;
  pickup: string;
  pickup_note: string;
  dropoff: string;
  notes: string;
  collect: number;
  plus_tip: number;
  collect_cents: number | null;
  commission_cents: number | null;
  driver_cents: number;
  status: RideStatus;
  offered: boolean;
  settled: boolean;
};
export type DriverData = { today: string; rides: DriverRide[] };

export const CATEGORIES: Record<Business, Record<Kind, string[]>> = {
  turo: {
    in: ["trip", "reimbursement", "other"],
    out: ["maintenance", "payment", "insurance", "cleaning", "fuel", "tolls", "other"],
  },
  uber: {
    in: ["uber", "tips", "other"],
    out: ["fuel", "maintenance", "payment", "insurance", "cleaning", "tolls", "other"],
  },
};

export function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split("-").map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

export function money(cents: number, always = false): string {
  const abs = Math.abs(cents);
  const s = (abs / 100).toLocaleString("en-US", {
    minimumFractionDigits: always || abs % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return `${cents < 0 ? "−" : ""}$${s}`;
}

/** "1,234.50", "1234,5" or "65" to cents; null when it is not a valid amount. */
export function parseMoney(raw: string): number | null {
  let s = raw.replace(/[$\s]/g, "");
  if (!s) return null;
  const last = Math.max(s.lastIndexOf(","), s.lastIndexOf("."));
  // A separator followed by 1 or 2 final digits is the decimal mark; others group thousands.
  if (last >= 0 && s.length - last - 1 <= 2) {
    s = s.slice(0, last).replace(/[.,]/g, "") + "." + s.slice(last + 1);
  } else s = s.replace(/[.,]/g, "");
  if (!/^\d*\.?\d*$/.test(s) || !/\d/.test(s)) return null;
  const cents = Math.round(Number(s) * 100);
  return cents <= 100_000_000 ? cents : null;
}

export type Totals = { in: number; out: number };
export type Movement = {
  id: string;
  date: string;
  business: "turo" | "rides" | "uber";
  kind: Kind;
  category: string;
  label: string;
  amount: number;
};

/** Every money movement: ledger entries plus completed rides (client total in, driver share out). */
export function movements(d: AdminData): Movement[] {
  const names = new Map(d.vehicles.map((v) => [v.id, v.name]));
  const drivers = new Map(d.drivers.map((v) => [v.id, v.name]));
  const out: Movement[] = d.tx.map((x) => ({
    id: x.id,
    date: x.date,
    business: x.business,
    kind: x.kind,
    category: x.category,
    label: [x.vehicle_id && names.get(x.vehicle_id), x.note].filter(Boolean).join(" · "),
    amount: x.amount_cents,
  }));
  for (const r of d.rides) {
    if (r.status !== "completed") continue;
    const base = { date: r.date, business: "rides" as const };
    out.push({ ...base, id: r.id + ":in", kind: "in", category: "ride", label: r.passenger, amount: r.total_cents });
    if (r.driver_cents > 0)
      out.push({
        ...base,
        id: r.id + ":out",
        kind: "out",
        category: "driver_pay",
        label: (r.driver_id && drivers.get(r.driver_id)) || "",
        amount: r.driver_cents,
      });
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

export function sum(list: { kind: Kind; amount: number }[]): Totals {
  const t = { in: 0, out: 0 };
  for (const m of list) t[m.kind] += m.amount;
  return t;
}

export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export function time12(time: string): string {
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

/** The message in the owner's own format. Always English: it goes to the drivers. */
export function dispatchText(
  r: Pick<Ride, "date" | "time" | "passenger" | "phone" | "pax" | "pickup" | "pickup_note" | "dropoff" | "notes" | "collect" | "plus_tip" | "total_cents" | "driver_cents">,
  opts: { full: boolean; url?: string },
): string {
  const [y, m, d] = r.date.split("-");
  const day = DAYS[new Date(Date.UTC(+y, +m - 1, +d)).getUTCDay()];
  const block = (...l: (string | false | undefined)[]) => l.filter(Boolean).join("\n");
  return [
    block(`${m}.${d}.${y.slice(2)} ${day}`, `At ${time12(r.time)}`),
    opts.full && block(r.passenger, r.phone),
    block(r.pax > 1 && `${r.pax} passengers`, r.notes),
    block("From", r.pickup, r.pickup_note),
    block("To", r.dropoff),
    r.collect
      ? block(
          `Collect ${money(r.total_cents)}${r.plus_tip ? " plus tip" : ""}.`,
          `Commission ${money(r.total_cents - r.driver_cents)}.`,
        )
      : block("Do not collect.", `I pay you ${money(r.driver_cents)}.`),
    opts.url && `Open the app to answer: ${opts.url}`,
    "Thank you",
  ]
    .filter(Boolean)
    .join("\n\n");
}
