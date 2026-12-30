/** The administrators' daily reminder to write down the day's money. */
import type { D1Database } from "@cloudflare/workers-types";
import { notify, type Lang, type Payload } from "./push";

/** Date and hour in South Florida. */
export function florida(at = new Date()): { date: string; hour: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

/** Counts only, never amounts: this can show on a locked screen. */
export async function reminderText(db: D1Database, date: string): Promise<(lang: Lang) => Payload> {
  const n = await db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM tx WHERE date = ?1 AND auto = 0 AND deleted_at IS NULL)
              + (SELECT COUNT(*) FROM ride_tx WHERE date = ?1 AND deleted_at IS NULL) AS notes,
              (SELECT COUNT(*) FROM rides WHERE status = 'assigned' AND date <= ?1) AS rides`,
    )
    .bind(date)
    .first<{ notes: number; rides: number }>();
  const notes = n?.notes ?? 0;
  const rides = n?.rides ?? 0;
  return (lang) => {
    const pt = lang === "pt";
    const first = notes
      ? pt
        ? `${notes} ${notes === 1 ? "anotação" : "anotações"} hoje. Falta alguma?`
        : `${notes} ${notes === 1 ? "entry" : "entries"} today. Anything missing?`
      : pt
        ? "Nada anotado hoje ainda. Toque para anotar."
        : "Nothing written down today yet. Tap to add it.";
    const second = !rides ? "" : pt ? `${rides} ${rides === 1 ? "corrida" : "corridas"} para marcar como concluída${rides === 1 ? "" : "s"}.` : `${rides} ${rides === 1 ? "ride" : "rides"} to mark as completed.`;
    return {
      title: pt ? "Ganhos e gastos de hoje" : "Today's income and expenses",
      body: [first, second].filter(Boolean).join("\n"),
      tag: "daily",
      open: "day",
    };
  };
}

/** Runs every hour. If an hour was missed, the next one catches up. */
export async function sendReminders(c: { db: D1Database; vapid?: string; origin: string }, at = new Date()): Promise<void> {
  if (!c.vapid) return;
  const { date, hour } = florida(at);
  const { results } = await c.db
    .prepare(
      `UPDATE users SET reminded_on = ?1 WHERE role = 'admin' AND active = 1 AND remind_at <= ?2
       AND (reminded_on IS NULL OR reminded_on < ?1) RETURNING id`,
    )
    .bind(date, hour)
    .all<{ id: string }>();
  if (results.length) await notify(c, { users: results.map((x) => x.id) }, await reminderText(c.db, date));
}
