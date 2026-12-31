import type { D1Database } from "@cloudflare/workers-types";
import { z } from "zod";
import {
  clearAttempts,
  clearCookie,
  cleanCode,
  createSession,
  currentUser,
  hashPassword,
  randomCode,
  safeEqual,
  sha256,
  tokenHash,
  tooManyAttempts,
  verifyPassword,
} from "./auth";
import { CalendarError, calendarName, openCalendar } from "./calendar";
import { googleReady, googleStart } from "./google";
import { alertText, isPushService, notify, publicKey, type Alert, type To } from "./push";
import { florida, reminderText } from "./reminder";
import { addMonths, CATEGORIES, hasAccess, type DriverRide, type Me, type Ride } from "../shared";

export type Env = {
  DB: D1Database;
  /** SHA-256 of the one-time activation code. It only works while no admin exists. */
  SETUP_HASH?: string;
  /** Private key for push notifications (JWK). Without it, alerts are simply not offered. */
  VAPID_KEY?: string;
  /** The app's address: tells the push services who sends the daily reminder. */
  ORIGIN?: string;
  /** Google sign-in client. Without both, the button does not appear. */
  GOOGLE_ID?: string;
  GOOGLE_SECRET?: string;
};

class ApiError extends Error {
  constructor(
    public code: string,
    public status = 400,
  ) {
    super(code);
  }
}
type Ctx = { env: Env; db: D1Database; setupHash: string; request: Request; me: Me; setCookie: (c: string) => void; vapid?: string; later: (p: Promise<unknown>) => void };
type AlertRow = Pick<Ride, "id" | "date" | "time" | "pickup" | "dropoff" | "driver_cents" | "driver_id" | "self_drive" | "status">;

const rideRow = (c: Ctx, id: string) =>
  c.db.prepare("SELECT id, date, time, pickup, dropoff, driver_cents, driver_id, self_drive, status FROM rides WHERE id = ?").bind(id).first<AlertRow>();
/** Each administrator connects their own calendar; nobody reaches another person's. */
const calendarKey = (userId: string) => `calendar:${userId}`;
async function savedCalendar(db: D1Database, userId: string): Promise<{ link: string; name: string } | null> {
  const row = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(calendarKey(userId)).first<{ value: string }>();
  return row ? JSON.parse(row.value) : null;
}

/** A new password or a removed access also ends the way in through Google. */
const NO_GOOGLE = "google_sub = NULL, google_email = NULL";

/** Alerts go out after the answer, so the screen never waits for them. */
const alert = (c: Ctx, to: To, kind: Alert, ride?: AlertRow | null) =>
  c.later(notify({ db: c.db, vapid: c.vapid, origin: new URL(c.request.url).origin }, to, (lang) => alertText(kind, lang, ride ?? undefined, c.me.name)));

const id = z.string().min(1).max(80);
const text = (max: number) => z.string().trim().max(max);
const name = z.string().trim().min(1).max(80);
const cents = z.number().int().min(0).max(100_000_000);
const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._@+-]{3,60}$/);
const password = z.string().min(8).max(200);
const date = z
  .string()
  .regex(/^20\d\d-\d\d-\d\d$/)
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  });
const month = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/);

/** The business runs in South Florida, so "today" is Eastern time. */
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

const changed = (r: { meta: { changes?: number } }) => (r.meta.changes ?? 0) > 0;

/** Posts each car's monthly payment and insurance once per month, on its due day. */
async function postRecurring(db: D1Database) {
  const now = today();
  const { results } = await db
    .prepare(
      `SELECT id, business, payment_cents, insurance_cents, due_day, post_from FROM vehicles
       WHERE active = 1 AND (last_posted IS NULL OR last_posted < ?)`,
    )
    .bind(now)
    .all<{ id: string; business: string; payment_cents: number; insurance_cents: number; due_day: number; post_from: string }>();
  const thisMonth = now.slice(0, 7);
  const jobs = [];
  for (const v of results) {
    for (let m = v.post_from, i = 0; m <= thisMonth && i < 36; m = addMonths(m, 1), i++) {
      const due = `${m}-${String(v.due_day).padStart(2, "0")}`;
      if (due > now) continue;
      for (const [cat, amount] of [
        ["payment", v.payment_cents],
        ["insurance", v.insurance_cents],
      ] as const) {
        if (amount > 0)
          jobs.push(
            db
              .prepare(
                `INSERT OR IGNORE INTO tx (id, business, vehicle_id, kind, category, amount_cents, date, auto, created_at)
                 VALUES (?, ?, ?, 'out', ?, ?, ?, 1, ?)`,
              )
              .bind(`auto:${v.id}:${cat}:${m}`, v.business, v.id, cat, amount, due, Date.now()),
          );
      }
    }
    jobs.push(
      db.prepare("UPDATE vehicles SET last_posted = ?, post_from = ? WHERE id = ?").bind(now, thisMonth, v.id),
    );
  }
  if (jobs.length) await db.batch(jobs);
}

async function saveImage(db: D1Database, dataUrl: string): Promise<string> {
  const m = dataUrl.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/);
  if (!m || m[1].length > 600_000 || !m[1].startsWith("/9j/")) throw new ApiError("bad_image");
  const key = crypto.randomUUID();
  await db
    .prepare("INSERT INTO images (id, mime, data, created_at) VALUES (?, 'image/jpeg', ?, ?)")
    .bind(key, m[1], Date.now())
    .run();
  return key;
}

function op<S extends z.ZodType>(
  role: "public" | "any" | "admin" | "driver",
  schema: S,
  run: (args: z.infer<S>, c: Ctx) => Promise<unknown>,
) {
  return { role, schema, run: run as (args: unknown, c: Ctx) => Promise<unknown> };
}
const none = z.object({});

const rideInput = z
  .object({
    id: id.nullable(),
    date,
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    passenger: name,
    phone: text(40),
    pax: z.number().int().min(1).max(60),
    pickup: z.string().trim().min(1).max(300),
    pickup_note: text(200),
    dropoff: z.string().trim().min(1).max(300),
    notes: text(500),
    private_note: text(2000),
    collect: z.boolean(),
    plus_tip: z.boolean(),
    total_cents: cents,
    driver_cents: cents,
    /** Only for a new ride: whoever saves it will drive. */
    self_drive: z.boolean().optional(),
  })
  .refine((r) => !r.collect || r.driver_cents <= r.total_cents);

const ops = {
  me: op("public", none, async (_, c) => {
    const me = await currentUser(c.db, c.request);
    const google = googleReady(c.env);
    if (me) return { me, ready: true, google };
    const admin = await c.db.prepare("SELECT 1 AS x FROM users WHERE role = 'admin'").first();
    return { me: null, ready: !!admin, google };
  }),

  googleLogin: op("public", none, async (_, c) => {
    if (!googleReady(c.env)) throw new ApiError("not_found", 404);
    const { url, cookie } = await googleStart(c.env, c.request);
    c.setCookie(cookie);
    return { url };
  }),

  /** Asks for the password, so a phone left unlocked cannot gain a second way in. */
  googleLink: op("any", z.object({ password: z.string().max(200) }), async (a, c) => {
    if (!googleReady(c.env)) throw new ApiError("not_found", 404);
    if (await tooManyAttempts(c.db, c.request, c.me.username)) throw new ApiError("too_many", 429);
    const u = await c.db.prepare("SELECT pass_hash FROM users WHERE id = ?").bind(c.me.id).first<{ pass_hash: string }>();
    if (!(await verifyPassword(a.password, u?.pass_hash ?? null))) throw new ApiError("bad_password", 403);
    await clearAttempts(c.db, c.request, c.me.username);
    const { url, cookie } = await googleStart(c.env, c.request, c.me.id);
    c.setCookie(cookie);
    return { url };
  }),

  googleUnlink: op("any", none, async (_, c) => {
    await c.db.prepare(`UPDATE users SET ${NO_GOOGLE} WHERE id = ?`).bind(c.me.id).run();
    return {};
  }),

  setup: op("public", z.object({ code: text(80), name, username, password }), async (a, c) => {
    if (await tooManyAttempts(c.db, c.request, "#setup")) throw new ApiError("too_many", 429);
    const exists = await c.db.prepare("SELECT 1 AS x FROM users WHERE role = 'admin'").first();
    if (exists) throw new ApiError("already_setup", 409);
    if (!safeEqual(await sha256(cleanCode(a.code)), c.setupHash)) throw new ApiError("bad_code", 403);
    const recovery = randomCode();
    const uid = crypto.randomUUID();
    const made = await c.db
      .prepare(
        `INSERT INTO users (id, role, name, username, pass_hash, recovery_hash, created_at)
         SELECT ?, 'admin', ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin')`,
      )
      .bind(uid, a.name, a.username, await hashPassword(a.password), await sha256(cleanCode(recovery)), Date.now())
      .run();
    if (!changed(made)) throw new ApiError("already_setup", 409);
    c.setCookie(await createSession(c.db, uid));
    return { recovery };
  }),

  login: op("public", z.object({ username: text(80).toLowerCase(), password: z.string().max(200) }), async (a, c) => {
    if (await tooManyAttempts(c.db, c.request, a.username)) throw new ApiError("too_many", 429);
    const u = await c.db
      .prepare("SELECT id, pass_hash, active FROM users WHERE username = ?")
      .bind(a.username)
      .first<{ id: string; pass_hash: string; active: number }>();
    const ok = await verifyPassword(a.password, u?.pass_hash ?? null);
    if (!ok || !u?.active) throw new ApiError("bad_login", 401);
    await clearAttempts(c.db, c.request, a.username);
    c.setCookie(await createSession(c.db, u.id));
    return {};
  }),

  recover: op("public", z.object({ username, code: text(80), password }), async (a, c) => {
    if (await tooManyAttempts(c.db, c.request, a.username)) throw new ApiError("too_many", 429);
    const u = await c.db
      .prepare("SELECT id, recovery_hash FROM users WHERE username = ? AND role = 'admin' AND active = 1 AND recovery_hash IS NOT NULL")
      .bind(a.username)
      .first<{ id: string; recovery_hash: string }>();
    if (!u || !safeEqual(await sha256(cleanCode(a.code)), u.recovery_hash)) throw new ApiError("bad_code", 403);
    const recovery = randomCode();
    await c.db.batch([
      c.db
        .prepare(`UPDATE users SET pass_hash = ?, recovery_hash = ?, ${NO_GOOGLE} WHERE id = ?`)
        .bind(await hashPassword(a.password), await sha256(cleanCode(recovery)), u.id),
      c.db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(u.id),
    ]);
    c.setCookie(await createSession(c.db, u.id));
    return { recovery };
  }),

  logout: op("any", none, async (_, c) => {
    const h = await tokenHash(c.request);
    await c.db.batch([
      c.db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(h),
      c.db.prepare("DELETE FROM push_subs WHERE session = ?").bind(h),
    ]);
    c.setCookie(clearCookie);
    return {};
  }),

  changePassword: op("any", z.object({ current: z.string().max(200), password }), async (a, c) => {
    if (await tooManyAttempts(c.db, c.request, c.me.username)) throw new ApiError("too_many", 429);
    const u = await c.db.prepare("SELECT pass_hash, recovery_hash FROM users WHERE id = ?")
      .bind(c.me.id)
      .first<{ pass_hash: string; recovery_hash: string | null }>();
    if (!(await verifyPassword(a.current, u?.pass_hash ?? null))) throw new ApiError("bad_password", 403);
    if (a.current === a.password) throw new ApiError("same_password");
    await clearAttempts(c.db, c.request, c.me.username);
    // Admins created by another admin get their own recovery code here.
    const recovery = c.me.role === "admin" && !u?.recovery_hash ? randomCode() : null;
    // Signs out every other device.
    await c.db.batch([
      c.db.prepare("UPDATE users SET pass_hash = ?, must_change = 0, recovery_hash = COALESCE(?, recovery_hash) WHERE id = ?")
        .bind(await hashPassword(a.password), recovery && (await sha256(cleanCode(recovery))), c.me.id),
      c.db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(c.me.id),
    ]);
    const cookie = await createSession(c.db, c.me.id);
    // This device stays signed in, so it keeps its alerts.
    await c.db
      .prepare("UPDATE push_subs SET session = ? WHERE session = ?")
      .bind(await sha256(cookie.split(/[=;]/)[1]), await tokenHash(c.request))
      .run();
    c.setCookie(cookie);
    return { recovery };
  }),

  /** Six months ending in `month`, plus every ride that still needs attention. */
  adminData: op("admin", z.object({ month }), async (a, c) => {
    await postRecurring(c.db);
    const from = `${addMonths(a.month, -5)}-01`;
    const to = `${a.month}-31`;
    const now = today();
    const pending = `((date BETWEEN ?1 AND ?2) OR (status IN ('open','assigned')) OR (status = 'completed' AND settled_at IS NULL))`;
    const hasAlerts = "EXISTS (SELECT 1 FROM push_subs p JOIN sessions s ON s.token_hash = p.session WHERE s.user_id = users.id AND s.expires_at > ?)";
    const [vehicles, drivers, tx, rides, offers, admins] = await c.db.batch([
      c.db.prepare(
        `SELECT id, business, name, year, plate, payment_cents, insurance_cents, due_day, active, image_id
         FROM vehicles ORDER BY active DESC, name`,
      ),
      c.db.prepare(`SELECT id, name, username, phone, vehicle, active, deleted_at IS NOT NULL AS deleted, ${hasAlerts} AS alerts FROM users WHERE role = 'driver' ORDER BY active DESC, name`).bind(Date.now()),
      c.db
        .prepare(
          `SELECT id, business, vehicle_id, kind, category, amount_cents, date, note, auto, created_at FROM tx
             WHERE deleted_at IS NULL AND date BETWEEN ?1 AND ?2
           UNION ALL
           SELECT id, 'rides', NULL, kind, category, amount_cents, date, note, 0, created_at FROM ride_tx
             WHERE deleted_at IS NULL AND date BETWEEN ?1 AND ?2
           ORDER BY date DESC, created_at DESC`,
        )
        .bind(from, to),
      c.db.prepare(`SELECT * FROM rides WHERE ${pending} ORDER BY date, time`).bind(from, to),
      c.db
        .prepare(`SELECT ride_id, driver_id, status, sent_at FROM offers WHERE ride_id IN (SELECT id FROM rides WHERE ${pending})`)
        .bind(from, to),
      c.db.prepare(`SELECT id, name, username, phone, vehicle, active, remind_at, ${hasAlerts} AS alerts FROM users WHERE role = 'admin' ORDER BY created_at`).bind(Date.now()),
    ]);
    return {
      admins: admins.results,
      today: now,
      vehicles: vehicles.results,
      drivers: drivers.results,
      tx: tx.results,
      rides: rides.results,
      offers: offers.results,
    };
  }),

  saveVehicle: op(
    "admin",
    z.object({
      id: id.nullable(),
      business: z.enum(["turo", "uber"]),
      name,
      year: text(4),
      plate: text(20),
      payment_cents: cents,
      insurance_cents: cents,
      due_day: z.number().int().min(1).max(28),
      active: z.boolean(),
      image: z.string().max(700_000).nullable(),
    }),
    async (a, c) => {
      // Catch up on past months at the old amounts before they change.
      await postRecurring(c.db);
      const image = a.image ? await saveImage(c.db, a.image) : null;
      const vals = [a.name, a.year, a.plate, a.payment_cents, a.insurance_cents, a.due_day, a.active ? 1 : 0];
      const ym = today().slice(0, 7);
      if (a.id) {
        const old = await c.db.prepare("SELECT image_id FROM vehicles WHERE id = ?").bind(a.id).first<{ image_id: string | null }>();
        if (!old) throw new ApiError("not_found", 404);
        await c.db
          .prepare(
            `UPDATE vehicles SET name=?, year=?, plate=?, payment_cents=?, insurance_cents=?, due_day=?, active=?,
             image_id=COALESCE(?, image_id), post_from=?, last_posted=NULL WHERE id=?`,
          )
          .bind(...vals, image, ym, a.id)
          .run();
        if (image && old.image_id) await c.db.prepare("DELETE FROM images WHERE id = ?").bind(old.image_id).run();
        return { id: a.id };
      }
      const vid = crypto.randomUUID();
      await c.db
        .prepare(
          `INSERT INTO vehicles (name, year, plate, payment_cents, insurance_cents, due_day, active, image_id, post_from, id, business, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(...vals, image, ym, vid, a.business, Date.now())
        .run();
      return { id: vid };
    },
  ),

  saveTx: op(
    "admin",
    z
      .object({
        id: id.nullable(),
        business: z.enum(["turo", "uber", "rides"]),
        vehicle_id: id.nullable(),
        kind: z.enum(["in", "out"]),
        category: z.string().max(20),
        amount_cents: cents.min(1),
        date,
        note: text(200),
      })
      .refine((t) => CATEGORIES[t.business][t.kind].includes(t.category)),
    async (a, c) => {
      if (a.business === "rides") {
        if (a.vehicle_id) throw new ApiError("invalid");
        const vals = [a.kind, a.category, a.amount_cents, a.date, a.note];
        const r = a.id
          ? await c.db.prepare("UPDATE ride_tx SET kind=?, category=?, amount_cents=?, date=?, note=? WHERE id=? AND deleted_at IS NULL").bind(...vals, a.id).run()
          : await c.db
              .prepare("INSERT INTO ride_tx (kind, category, amount_cents, date, note, id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
              .bind(...vals, crypto.randomUUID(), Date.now())
              .run();
        if (!changed(r)) throw new ApiError("not_found", 404);
        return {};
      }
      if (a.vehicle_id) {
        const v = await c.db.prepare("SELECT 1 AS x FROM vehicles WHERE id = ? AND business = ?").bind(a.vehicle_id, a.business).first();
        if (!v) throw new ApiError("not_found", 404);
      }
      if (a.id) {
        const r = await c.db
          .prepare("UPDATE tx SET vehicle_id=?, kind=?, category=?, amount_cents=?, date=?, note=? WHERE id=? AND deleted_at IS NULL")
          .bind(a.vehicle_id, a.kind, a.category, a.amount_cents, a.date, a.note, a.id)
          .run();
        if (!changed(r)) throw new ApiError("not_found", 404);
        return {};
      }
      await c.db
        .prepare(
          "INSERT INTO tx (id, business, vehicle_id, kind, category, amount_cents, date, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(crypto.randomUUID(), a.business, a.vehicle_id, a.kind, a.category, a.amount_cents, a.date, a.note, Date.now())
        .run();
      return {};
    },
  ),

  // Kept as a hidden row so a deleted monthly entry is not posted again.
  deleteTx: op("admin", z.object({ id }), async (a, c) => {
    await c.db.batch(["tx", "ride_tx"].map((table) => c.db.prepare(`UPDATE ${table} SET deleted_at = ? WHERE id = ?`).bind(Date.now(), a.id)));
    return {};
  }),

  saveRide: op("admin", rideInput, async (a, c) => {
    const vals = [
      a.date, a.time, a.passenger, a.phone, a.pax, a.pickup, a.pickup_note, a.dropoff, a.notes, a.private_note,
      a.collect ? 1 : 0, a.collect && a.plus_tip ? 1 : 0, a.total_cents, a.driver_cents, crypto.randomUUID(),
    ];
    if (a.id) {
      const before = await c.db.prepare("SELECT * FROM rides WHERE id = ?").bind(a.id).first<Ride>();
      const r = await c.db
        .prepare(
          `UPDATE rides SET date=?, time=?, passenger=?, phone=?, pax=?, pickup=?, pickup_note=?, dropoff=?, notes=?,
           private_note=?, collect=?, plus_tip=?, total_cents=?, driver_cents=?, rev=? WHERE id=?`,
        )
        .bind(...vals, a.id)
        .run();
      if (!changed(r)) throw new ApiError("not_found", 404);
      const seen = ["date", "time", "passenger", "phone", "pax", "pickup", "pickup_note", "dropoff", "notes", "total_cents", "driver_cents"] as const;
      if (before?.status === "assigned" && before.driver_id && !before.self_drive && (seen.some((k) => before[k] !== a[k]) || !!before.collect !== a.collect))
        alert(c, { users: [before.driver_id] }, "changed", await rideRow(c, a.id));
      return { id: a.id };
    }
    const rid = crypto.randomUUID();
    await c.db
      .prepare(
        `INSERT INTO rides (date, time, passenger, phone, pax, pickup, pickup_note, dropoff, notes, private_note,
         collect, plus_tip, total_cents, driver_cents, rev, id, created_at, status, driver_id, self_drive) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .bind(...vals, rid, Date.now(), ...(a.self_drive ? ["assigned", c.me.id, 1] : ["open", null, 0]))
      .run();
    return { id: rid };
  }),

  /** The latest ride of each client and route that matches a name or phone, to start a new ride from. */
  pastRides: op("admin", z.object({ q: z.string().trim().min(2).max(80) }), async (a, c) => {
    const like = (s: string) => `%${s.replace(/[\\%_]/g, "\\$&")}%`;
    const digits = a.q.replace(/\D/g, "");
    const { results } = await c.db
      .prepare(
        `SELECT * FROM (
           SELECT r.*, COUNT(*) OVER w AS times, ROW_NUMBER() OVER (w ORDER BY date DESC, time DESC) AS n FROM rides r
           WHERE status != 'cancelled' AND (passenger LIKE ?1 ESCAPE '\\'
             OR (?2 != '' AND replace(replace(replace(replace(phone, ' ', ''), '-', ''), '(', ''), ')', '') LIKE ?3))
           WINDOW w AS (PARTITION BY lower(passenger), lower(pickup), lower(dropoff))
         ) WHERE n = 1 ORDER BY date DESC, time DESC LIMIT 6`,
      )
      .bind(like(a.q), digits.length >= 3 ? digits : "", like(digits))
      .all<Ride & { times: number; n: number }>();
    return results.map(({ n: _, ...r }) => r);
  }),

  /** The secret address itself is never sent back to a screen. */
  calendar: op("admin", none, async (_, c) => ({ name: (await savedCalendar(c.db, c.me.id))?.name ?? null })),

  /** Saved only after the calendar really opened, so a wrong address never stays. */
  setCalendar: op("admin", z.object({ link: z.string().trim().max(500) }), async (a, c) => {
    if (!a.link) {
      await c.db.prepare("DELETE FROM settings WHERE key = ?").bind(calendarKey(c.me.id)).run();
      return { name: null };
    }
    const name = await calendarName(a.link);
    await c.db
      .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
      .bind(calendarKey(c.me.id), JSON.stringify({ link: a.link, name }))
      .run();
    return { name };
  }),

  offerRide: op("admin", z.object({ id, driver_ids: z.array(id).min(1).max(100) }), async (a, c) => {
    const now = Date.now();
    await c.db.batch(
      a.driver_ids.map((d) =>
        c.db
          .prepare(
            `INSERT INTO offers (ride_id, driver_id, status, sent_at)
             SELECT r.id, u.id, 'offered', ? FROM rides r, users u
             WHERE r.id = ? AND r.status = 'open' AND u.id = ? AND u.role = 'driver' AND u.active = 1
             ON CONFLICT (ride_id, driver_id) DO UPDATE SET status = 'offered', sent_at = excluded.sent_at`,
          )
          .bind(now, a.id, d),
      ),
    );
    const ride = await rideRow(c, a.id);
    if (ride?.status === "open") {
      const { results } = await c.db
        .prepare("SELECT driver_id FROM offers WHERE ride_id = ? AND status = 'offered' AND sent_at = ?")
        .bind(a.id, now)
        .all<{ driver_id: string }>();
      alert(c, { users: results.map((x) => x.driver_id) }, "offered", ride);
    }
    return {};
  }),

  withdrawOffer: op("admin", z.object({ id, driver_id: id }), async (a, c) => {
    await c.db.prepare("DELETE FROM offers WHERE ride_id = ? AND driver_id = ? AND status != 'accepted'").bind(a.id, a.driver_id).run();
    return {};
  }),

  /** Direct assignment, for when the driver already said yes by phone. */
  assignRide: op("admin", z.object({ id, driver_id: id }), async (a, c) => {
    const r = await c.db
      .prepare(
        `UPDATE rides SET driver_id = ?1, status = 'assigned' WHERE id = ?2 AND status = 'open'
         AND EXISTS (SELECT 1 FROM users WHERE id = ?1 AND role = 'driver' AND active = 1)`,
      )
      .bind(a.driver_id, a.id)
      .run();
    if (!changed(r)) throw new ApiError("taken", 409);
    await c.db
      .prepare(
        `INSERT INTO offers (ride_id, driver_id, status, sent_at) VALUES (?, ?, 'accepted', ?)
         ON CONFLICT (ride_id, driver_id) DO UPDATE SET status = 'accepted'`,
      )
      .bind(a.id, a.driver_id, Date.now())
      .run();
    alert(c, { users: [a.driver_id] }, "assigned", await rideRow(c, a.id));
    return {};
  }),

  /** The administrator drives this one, so nobody is paid for it. */
  driveMyself: op("admin", z.object({ id }), async (a, c) => {
    const r = await c.db
      .prepare("UPDATE rides SET driver_id = ?, self_drive = 1, status = 'assigned' WHERE id = ? AND status = 'open'")
      .bind(c.me.id, a.id)
      .run();
    if (!changed(r)) throw new ApiError("taken", 409);
    await c.db.prepare("DELETE FROM offers WHERE ride_id = ?").bind(a.id).run();
    return {};
  }),

  setRideStatus: op("admin", z.object({ id, status: z.enum(["open", "completed", "cancelled", "assigned"]) }), async (a, c) => {
    const before = await rideRow(c, a.id);
    const driver = before?.status === "assigned" && !before.self_drive && before.driver_id;
    if (a.status === "open") {
      // Reopen: the ride goes back to having no driver and no pending offers.
      await c.db.batch([
        c.db.prepare("UPDATE rides SET status = 'open', driver_id = NULL, self_drive = 0, settled_at = NULL WHERE id = ?").bind(a.id),
        c.db.prepare("DELETE FROM offers WHERE ride_id = ?").bind(a.id),
      ]);
      if (driver) alert(c, { users: [driver] }, "removed", before);
      return {};
    }
    const allowed = { completed: "'assigned'", assigned: "'completed'", cancelled: "'open','assigned'" }[a.status];
    const r = await c.db
      .prepare(`UPDATE rides SET status = ?, settled_at = NULL WHERE id = ? AND status IN (${allowed})`)
      .bind(a.status, a.id)
      .run();
    if (!changed(r)) throw new ApiError("taken", 409);
    if (driver && a.status === "cancelled") alert(c, { users: [driver] }, "cancelled", before);
    return {};
  }),

  settleRides: op("admin", z.object({ ids: z.array(id).min(1).max(500), settled: z.boolean() }), async (a, c) => {
    await c.db.batch(
      a.ids.map((r) =>
        c.db.prepare("UPDATE rides SET settled_at = ? WHERE id = ? AND status = 'completed'").bind(a.settled ? Date.now() : null, r),
      ),
    );
    return {};
  }),

  /** Creates or edits a driver or a fellow admin. Nobody can edit their own access here. */
  saveUser: op(
    "admin",
    z.object({ role: z.enum(["driver", "admin"]), id: id.nullable(), name, username: username.or(z.literal("")), phone: text(40), vehicle: text(80), active: z.boolean(), reset: z.boolean() }),
    async (a, c) => {
      if (a.id === c.me.id) throw new ApiError("forbidden", 403);
      if (!a.username) {
        // A driver who only gets rides by message: no sign-in, so the row gets a name and password nobody knows.
        if (a.role !== "driver" || a.reset) throw new ApiError("invalid");
        const old = a.id ? await c.db.prepare("SELECT username FROM users WHERE id = ? AND role = 'driver' AND deleted_at IS NULL").bind(a.id).first<{ username: string }>() : null;
        if (a.id && !old) throw new ApiError("not_found", 404);
        if (old && hasAccess(old.username)) throw new ApiError("invalid");
        a.username = old?.username ?? `driver-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
      } else if (!hasAccess(a.username)) throw new ApiError("invalid");
      else if (a.id && !a.reset) {
        const old = await c.db.prepare("SELECT username FROM users WHERE id = ? AND deleted_at IS NULL").bind(a.id).first<{ username: string }>();
        if (!old) throw new ApiError("not_found", 404);
        if ( !hasAccess(old.username)) a.reset = true;
      }
      const dup = await c.db.prepare("SELECT id FROM users WHERE username = ?").bind(a.username).first<{ id: string }>();
      if (dup && dup.id !== a.id) throw new ApiError("username_taken", 409);
      const temp = !a.id || a.reset ? randomCode(2, 4).toLowerCase() : null;
      const hash = temp && (await hashPassword(temp));
      if (!a.id) {
        await c.db
          .prepare(
            `INSERT INTO users (id, role, name, username, phone, vehicle, pass_hash, must_change, active, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
          )
          .bind(crypto.randomUUID(), a.role, a.name, a.username, a.phone, a.vehicle, hash, a.active ? 1 : 0, Date.now())
          .run();
        return { temp: hasAccess(a.username) ? temp : null };
      }
      const jobs = [
        c.db
          .prepare("UPDATE users SET name=?, username=?, phone=?, vehicle=?, active=? WHERE id=? AND role=? AND deleted_at IS NULL")
          .bind(a.name, a.username, a.phone, a.vehicle, a.active ? 1 : 0, a.id, a.role),
      ];
      if (hash)
        jobs.push(c.db.prepare(`UPDATE users SET pass_hash=?, must_change=1, recovery_hash=NULL, ${NO_GOOGLE} WHERE id=? AND role=?`).bind(hash, a.id, a.role));
      if (hash || !a.active)
        jobs.push(
          c.db.prepare("DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE id = ? AND role = ?)").bind(a.id, a.role),
        );
      if (!a.active) jobs.push(c.db.prepare(`UPDATE users SET ${NO_GOOGLE} WHERE id = ? AND role = ?`).bind(a.id, a.role));
      if (!a.active) jobs.push(c.db.prepare("DELETE FROM settings WHERE key = ?").bind(calendarKey(a.id)));
      if (!a.active) jobs.push(c.db.prepare("DELETE FROM offers WHERE driver_id = ? AND status = 'offered'").bind(a.id));
      await c.db.batch(jobs);
      return { temp };
    },
  ),

  /** Past rides keep the driver's name; everything else about them goes. */
  deleteDriver: op("admin", z.object({ id }), async (a, c) => {
    const found = await c.db.prepare("SELECT 1 AS x FROM users WHERE id = ? AND role = 'driver' AND deleted_at IS NULL").bind(a.id).first();
    if (!found) throw new ApiError("not_found", 404);
    const free = "NOT EXISTS (SELECT 1 FROM rides WHERE driver_id = ?1 AND status = 'assigned')";
    const [r] = await c.db.batch([
      c.db
        .prepare(`UPDATE users SET deleted_at = ?2, active = 0, username = ?3, phone = '', vehicle = '', pass_hash = '', ${NO_GOOGLE} WHERE id = ?1 AND ${free}`)
        .bind(a.id, Date.now(), `driver-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`),
      c.db.prepare(`DELETE FROM push_subs WHERE session IN (SELECT token_hash FROM sessions WHERE user_id = ?1) AND ${free}`).bind(a.id),
      c.db.prepare(`DELETE FROM sessions WHERE user_id = ?1 AND ${free}`).bind(a.id),
      c.db.prepare(`DELETE FROM offers WHERE driver_id = ?1 AND status != 'accepted' AND ${free}`).bind(a.id),
      c.db.prepare("DELETE FROM users WHERE id = ?1 AND deleted_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM rides WHERE driver_id = ?1)").bind(a.id),
    ]);
    if (!changed(r)) throw new ApiError("driver_busy", 409);
    return {};
  }),

  setReminder: op("admin", z.object({ hour: z.number().int().min(0).max(23).nullable() }), async (a, c) => {
    const now = florida();
    // An hour that already passed today starts tomorrow.
    await c.db
      .prepare("UPDATE users SET remind_at = ?, reminded_on = ? WHERE id = ?")
      .bind(a.hour, a.hour !== null && a.hour <= now.hour ? now.date : null, c.me.id)
      .run();
    return {};
  }),

  testReminder: op("admin", none, async (_, c) => {
    const say = await reminderText(c.db, today());
    c.later(notify({ db: c.db, vapid: c.vapid, origin: new URL(c.request.url).origin }, { session: (await tokenHash(c.request))! }, say));
    return {};
  }),

  driverData: op("driver", none, async (_, c) => {
    const now = today();
    const cutoff = `${addMonths(now.slice(0, 7), -5)}-01`;
    const { results } = await c.db
      .prepare(
        `SELECT r.*, (r.driver_id IS ?1) AS mine FROM rides r
         WHERE (r.driver_id = ?1 AND (r.date >= ?2 OR r.status = 'assigned' OR (r.status = 'completed' AND r.settled_at IS NULL))
                AND NOT (r.status = 'cancelled' AND r.date < ?3))
            OR (r.status = 'open' AND EXISTS (SELECT 1 FROM offers o WHERE o.ride_id = r.id AND o.driver_id = ?1 AND o.status = 'offered'))
         ORDER BY r.date, r.time`,
      )
      .bind(c.me.id, cutoff, now)
      .all<Ride & { mine: number }>();
    // Built field by field: private notes and the client's prepaid price must never reach a driver.
    const rides: DriverRide[] = results.map((r) => ({
      id: r.id,
      rev: r.rev,
      date: r.date,
      time: r.time,
      passenger: r.mine ? r.passenger : null,
      phone: r.mine ? r.phone : null,
      pax: r.pax,
      pickup: r.pickup,
      pickup_note: r.pickup_note,
      dropoff: r.dropoff,
      notes: r.notes,
      collect: r.collect,
      plus_tip: r.plus_tip,
      collect_cents: r.collect ? r.total_cents : null,
      commission_cents: r.collect ? r.total_cents - r.driver_cents : null,
      driver_cents: r.driver_cents,
      status: r.status,
      offered: !r.mine,
      settled: r.settled_at !== null,
    }));
    return { today: now, rides };
  }),

  /** First driver to accept wins; `rev` stops someone accepting terms that just changed. */
  acceptRide: op("driver", z.object({ id, rev: id }), async (a, c) => {
    const [r] = await c.db.batch([
      c.db
        .prepare(
          `UPDATE rides SET driver_id = ?1, status = 'assigned' WHERE id = ?2 AND rev = ?3 AND status = 'open'
           AND EXISTS (SELECT 1 FROM offers WHERE ride_id = ?2 AND driver_id = ?1 AND status = 'offered')`,
        )
        .bind(c.me.id, a.id, a.rev),
      c.db
        .prepare(
          `UPDATE offers SET status = 'accepted' WHERE ride_id = ?2 AND driver_id = ?1
           AND EXISTS (SELECT 1 FROM rides WHERE id = ?2 AND driver_id = ?1)`,
        )
        .bind(c.me.id, a.id),
    ]);
    if (!changed(r)) throw new ApiError("taken", 409);
    alert(c, { admins: true }, "accepted", await rideRow(c, a.id));
    return {};
  }),

  declineRide: op("driver", z.object({ id }), async (a, c) => {
    const r = await c.db
      .prepare("UPDATE offers SET status = 'declined' WHERE ride_id = ? AND driver_id = ? AND status = 'offered'")
      .bind(a.id, c.me.id)
      .run();
    if (changed(r)) alert(c, { admins: true }, "declined", await rideRow(c, a.id));
    return {};
  }),

  completeRide: op("driver", z.object({ id }), async (a, c) => {
    const r = await c.db
      .prepare("UPDATE rides SET status = 'completed' WHERE id = ? AND driver_id = ? AND status = 'assigned' AND date <= ?")
      .bind(a.id, c.me.id, today())
      .run();
    if (!changed(r)) throw new ApiError("too_early", 409);
    alert(c, { admins: true }, "completed", await rideRow(c, a.id));
    return {};
  }),

  alertsKey: op("any", none, async (_, c) => ({ key: publicKey(c.vapid) })),

  alertsOn: op(
    "any",
    z.object({
      endpoint: z.string().max(1000).refine(isPushService),
      p256dh: z.string().regex(/^B[\w-]{86}$/),
      auth: z.string().regex(/^[\w-]{22}$/),
      lang: z.enum(["en", "pt"]),
      first: z.boolean(),
    }),
    async (a, c) => {
      const session = (await tokenHash(c.request))!;
      await c.db.batch([
        c.db.prepare("DELETE FROM push_subs WHERE session NOT IN (SELECT token_hash FROM sessions)"),
        // One device per sign-in.
        c.db.prepare("DELETE FROM push_subs WHERE session = ? AND endpoint != ?").bind(session, a.endpoint),
        c.db
          .prepare(
            `INSERT INTO push_subs (endpoint, session, p256dh, auth, lang) VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (endpoint) DO UPDATE SET session = excluded.session, p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang`,
          )
          .bind(a.endpoint, session, a.p256dh, a.auth, a.lang),
      ]);
      if (a.first) alert(c, { session }, "on");
      return {};
    },
  ),

  alertsOff: op("any", z.object({ endpoint: z.string().max(1000) }), async (a, c) => {
    await c.db.prepare("DELETE FROM push_subs WHERE endpoint = ? AND session = ?").bind(a.endpoint, await tokenHash(c.request)).run();
    return {};
  }),
};
export type OpName = keyof typeof ops;

const json = (body: unknown, status = 200, cookies: string[] = []) => {
  const headers = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  for (const k of cookies) headers.append("set-cookie", k);
  return new Response(JSON.stringify(body), { status, headers });
};

export async function handleRpc(request: Request, env: Env, later: (p: Promise<unknown>) => void): Promise<Response> {
  const cookies: string[] = [];
  try {
    // A cross-site page cannot send this header without a CORS preflight, which is never granted.
    if (request.headers.get("x-jobs-dj") !== "1" || request.headers.get("sec-fetch-site") === "cross-site")
      throw new ApiError("forbidden", 403);
    const db = env.DB;
    const raw = await request.text();
    if (raw.length > 800_000) throw new ApiError("too_large", 413);
    let body: { op?: string; args?: unknown };
    try {
      body = JSON.parse(raw);
    } catch {
      throw new ApiError("invalid");
    }
    const key = String(body?.op);
    if (!Object.hasOwn(ops, key)) throw new ApiError("not_found", 404);
    const o = ops[key as OpName];
    const me = o.role === "public" ? null : await currentUser(db, request);
    if (o.role !== "public") {
      if (!me) throw new ApiError("signed_out", 401);
      if (o.role !== "any" && o.role !== me.role) throw new ApiError("forbidden", 403);
      if (me.must_change && key !== "changePassword" && key !== "logout") throw new ApiError("must_change", 403);
    }
    const args = o.schema.safeParse(body.args ?? {});
    if (!args.success) throw new ApiError("invalid");
    const data = await o.run(args.data, { env, db, setupHash: env.SETUP_HASH ?? "", request, me: me as Me, setCookie: (k) => cookies.push(k), vapid: env.VAPID_KEY, later });
    return json({ data }, 200, cookies);
  } catch (e) {
    if (e instanceof ApiError) return json({ error: e.code }, e.status);
    if (e instanceof CalendarError) return json({ error: e.message }, 502);
    console.error("rpc failed", e instanceof Error ? e.message : "unknown");
    return json({ error: "server" }, 500);
  }
}

export async function handleImage(request: Request, env: Env, imageId: string): Promise<Response> {
  const db = env.DB;
  const me = await currentUser(db, request);
  if (me?.role !== "admin") return new Response("Forbidden", { status: 403 });
  const img = await db.prepare("SELECT mime, data FROM images WHERE id = ?").bind(imageId).first<{ mime: string; data: string }>();
  if (!img) return new Response("Not found", { status: 404 });
  return new Response(Uint8Array.from(atob(img.data), (ch) => ch.charCodeAt(0)), {
    headers: { "content-type": img.mime, "cache-control": "private, max-age=31536000, immutable" },
  });
}

/** Passes the calendar through to an administrator's device, which does the searching. */
export async function handleCalendar(request: Request, env: Env): Promise<Response> {
  if (request.headers.get("x-jobs-dj") !== "1" || request.headers.get("sec-fetch-site") === "cross-site") return json({ error: "forbidden" }, 403);
  const me = await currentUser(env.DB, request);
  if (!me) return json({ error: "signed_out" }, 401);
  if (me.role !== "admin" || me.must_change) return json({ error: "forbidden" }, 403);
  try {
    const saved = await savedCalendar(env.DB, me.id);
    if (!saved) return json({ error: "not_found" }, 404);
    const res = await openCalendar(saved.link);
    return new Response(res.body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  } catch (e) {
    return json({ error: e instanceof CalendarError ? e.message : "server" }, 502);
  }
}
