// Types and pure helpers used by both the server and the interface.
export type Business = "turo" | "uber";
/** Whose money it is: the two car businesses, or the private rides. */
export type Ledger = Business | "rides";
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
  /** 1 when removed: only the name is kept, for past rides. */
  deleted?: number;
  /** Administrators only: hour of the daily reminder. */
  remind_at?: number | null;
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
  business: Ledger;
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
  /** The driver, or the administrator when `self_drive` is 1. */
  driver_id: string | null;
  self_drive: number;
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

export const CATEGORIES: Record<Ledger, Record<Kind, string[]>> = {
  turo: {
    in: ["trip", "reimbursement", "other"],
    out: ["maintenance", "payment", "insurance", "cleaning", "fuel", "tolls", "other"],
  },
  uber: {
    in: ["uber", "tips", "other"],
    out: ["fuel", "maintenance", "payment", "insurance", "cleaning", "tolls", "other"],
  },
  rides: {
    in: ["tips", "other"],
    out: ["fuel", "tolls", "cleaning", "maintenance", "other"],
  },
};

/** The driver's share; nothing when an administrator drove. */
export const driverShare = (r: { driver_cents: number; self_drive: number }) => (r.self_drive ? 0 : r.driver_cents);
/** What changes hands after the ride: the driver's pay, or the commission the driver collected. */
export const dueAmount = (r: { collect: number; total_cents: number; driver_cents: number; self_drive: number }) =>
  r.self_drive ? 0 : r.collect ? r.total_cents - r.driver_cents : r.driver_cents;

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
  business: Ledger;
  kind: Kind;
  category: string;
  label: string;
  amount: number;
  vehicle_id?: string | null;
  /** The ride behind it, when it comes from one. */
  ride?: string;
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
    vehicle_id: x.vehicle_id,
  }));
  for (const r of d.rides) {
    if (r.status !== "completed") continue;
    const base = { date: r.date, business: "rides" as const, ride: r.id };
    out.push({ ...base, id: r.id + ":in", kind: "in", category: "ride", label: r.passenger, amount: r.total_cents });
    if (driverShare(r) > 0)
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

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * The message for the driver. Always English. `full` is for the driver who said yes: it adds the passenger's name and
 * phone. `bold` uses WhatsApp's *bold*, which Messages on iPhone would show as asterisks.
 */
export function dispatchText(
  r: Pick<Ride, "date" | "time" | "passenger" | "phone" | "pax" | "pickup" | "pickup_note" | "dropoff" | "notes" | "collect" | "plus_tip" | "total_cents" | "driver_cents">,
  opts: { full: boolean; bold: boolean },
): string {
  const [y, m, d] = r.date.split("-").map(Number);
  const day = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const b = (s: string) => (opts.bold ? `*${s}*` : s);
  const block = (...l: (string | false)[]) => l.filter(Boolean).join("\n");
  const total = money(r.total_cents);
  const driver = money(r.driver_cents);
  return [
    b(opts.full ? "✅ RIDE CONFIRMED" : "🚗 NEW RIDE"),
    block(`📅 ${day}, ${MONTHS[m - 1]} ${d}`, `🕘 ${time12(r.time).toUpperCase()}`),
    opts.full && block(`👤 ${r.passenger}`, !!r.phone && `📞 ${r.phone}`),
    block(`📍 ${b("Pick up:")} ${r.pickup}`, !!r.pickup_note && `(${r.pickup_note})`, `🏁 ${b("Drop off:")} ${r.dropoff}`),
    block(`👥 ${r.pax} ${r.pax === 1 ? "passenger" : "passengers"}`, !!r.notes && `📝 ${r.notes}`),
    r.collect
      ? block(`💵 ${b(`Collect ${total}`)} from the passenger${r.plus_tip ? ", plus tip" : ""}`, `You keep ${driver}. Send me ${money(r.total_cents - r.driver_cents)}.`)
      : block(`💵 ${b(`You get ${driver}`)}`, "I pay you. Do not collect from the passenger."),
    opts.full ? "Thank you!" : "Can you take it? Reply YES or NO.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** No amount for the driver yet, as when an administrator had planned to drive. */
export const missingPay = (r: Ride) => r.driver_cents === 0;

/** Drivers without access to the app have a made-up username that nobody knows. */
export const hasAccess = (username: string) => !/^driver-[0-9a-f]{12}$/.test(username);

/** An earlier ride, offered as a starting point for a new one. */
export type PastRide = Ride & { times: number };

/** An event found in the owner's Google calendar. */
export type CalendarEvent = { id: string; title: string; text: string; place: string; date: string; time: string };

/**
 * Best guess at the ride inside a calendar event. It reads labels such as "From", "Pick up" or "To", on the same line
 * or the line above; anything unsure stays empty, and the form shows the original text next to it.
 */
export function readEvent(e: CalendarEvent): { passenger: string; phone: string; pickup: string; dropoff: string } {
  const lines = e.text.split("\n").map((l) => l.trim());
  const after = (label: string) => {
    const re = new RegExp(`^(?:${label})\\s*(?:[:\\-–]\\s*(.*)|$)`, "i");
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(re);
      if (!m) continue;
      const v = m[1] || lines.slice(i + 1).find(Boolean) || "";
      return v.slice(0, 300);
    }
    return "";
  };
  const phone = `${e.title}\n${e.text}`.match(/\+?\d[\d\s().-]{8,17}\d/g)?.find((p) => {
    const n = p.replace(/\D/g, "").length;
    return n >= 10 && n <= 15 && !p.includes("\n");
  });
  return {
    passenger: (phone ? e.title.replace(phone, "") : e.title).replace(/[\s,;:–-]+$/, "").trim().slice(0, 80),
    phone: phone?.trim() ?? "",
    pickup: after("from|pick\\s*-?\\s*up|pu|de|origem|saída") || e.place,
    dropoff: after("to|drop\\s*-?\\s*off|do|para|destino"),
  };
}
