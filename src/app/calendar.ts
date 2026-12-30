import type { CalendarEvent } from "../shared";
import { RpcError } from "./ui";

type Entry = CalendarEvent & { find: string };

/** The whole calendar, read on this device and kept only while the app is open. */
export async function loadCalendar(): Promise<Entry[]> {
  let res: Response;
  try {
    res = await fetch("/api/calendar", { headers: { "x-jobs-dj": "1" }, signal: AbortSignal.timeout(40_000) });
  } catch {
    throw new RpcError("network");
  }
  if (!res.ok) throw new RpcError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "server");
  let text: string;
  try {
    text = await res.text();
  } catch {
    throw new RpcError("network");
  }
  return parseCalendar(text);
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

const unescape = (s: string) => s.replace(/\\(.)/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));

/** Descriptions can hold HTML. */
const plain = (s: string) =>
  s
    .replace(/<br\s*\/?>|<\/(p|div|li)>/gi, "\n")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

const florida = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Times in UTC become Florida time; times that carry their own zone are kept as written. */
function when(v: string): { date: string; time: string } {
  const m = v.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z?))?$/);
  if (!m) return { date: "", time: "" };
  if (!m[7]) return { date: `${m[1]}-${m[2]}-${m[3]}`, time: m[4] ? `${m[4]}:${m[5]}` : "" };
  const p = Object.fromEntries(florida.formatToParts(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

export function parseCalendar(ics: string): Entry[] {
  const out: Entry[] = [];
  let e: Record<string, string> | null = null;
  let inner = 0;
  for (const line of ics.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
    if (line === "BEGIN:VEVENT") {
      e = {};
      inner = 0;
    } else if (!e) continue;
    else if (line === "END:VEVENT") {
      const title = unescape(e.SUMMARY ?? "").trim().slice(0, 200);
      if (title && e.STATUS !== "CANCELLED") {
        const text = plain(unescape(e.DESCRIPTION ?? "")).slice(0, 3000);
        const place = unescape(e.LOCATION ?? "").trim().slice(0, 300);
        out.push({ id: `${e.UID ?? ""}|${e["RECURRENCE-ID"] ?? ""}|${out.length}`, title, text, place, ...when(e.DTSTART ?? ""), find: fold(`${title}\n${place}\n${text}`) });
      }
      e = null;
    } else if (line.startsWith("BEGIN:")) inner++;
    else if (line.startsWith("END:")) inner--;
    else if (!inner) {
      const m = line.match(/^([A-Z-]+)(?:;(?:"[^"]*"|[^":])*)?:(.*)$/);
      if (m && !(m[1] in e)) e[m[1]] = m[2];
    }
  }
  return out.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
}

/** The latest events holding every word typed, without repeating equal ones. */
export function searchEvents(all: Entry[], q: string): CalendarEvent[] {
  const words = fold(q).split(/\s+/).filter(Boolean);
  const seen = new Set<string>();
  const out: CalendarEvent[] = [];
  for (const e of all) {
    if (!words.every((w) => e.find.includes(w)) || seen.has(e.find)) continue;
    seen.add(e.find);
    if (out.push(e) === 6) break;
  }
  return out;
}
