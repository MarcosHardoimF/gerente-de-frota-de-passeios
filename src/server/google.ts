/** Read-only search in a Google calendar that its owner shared with this app's service account. */
import type { CalendarEvent } from "../shared";

const enc = new TextEncoder();
const b64 = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

type Key = { client_email: string; private_key: string };
/** The GOOGLE_KEY secret is the JSON file Google gives for a service account. */
function readKey(raw?: string): Key | null {
  try {
    const k = JSON.parse(raw ?? "") as Partial<Key>;
    return typeof k.client_email === "string" && typeof k.private_key === "string" ? (k as Key) : null;
  } catch {
    return null;
  }
}
export const robotEmail = (raw?: string) => readKey(raw)?.client_email ?? null;

/** Its message is one of the app's error codes. */
export class CalendarError extends Error {}

let cached: { email: string; token: string; until: number } | null = null;

async function accessToken(raw?: string): Promise<string> {
  const key = readKey(raw);
  if (!key) throw new CalendarError("cal_key");
  if (cached && cached.email === key.client_email && cached.until > Date.now()) return cached.token;
  let jwt: string;
  try {
    const der = Uint8Array.from(atob(key.private_key.replace(/-----[^-]+-----|\s/g, "")), (c) => c.charCodeAt(0));
    const pk = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
    const now = Math.floor(Date.now() / 1000);
    const part = (o: unknown) => b64(enc.encode(JSON.stringify(o)));
    const head = `${part({ alg: "RS256", typ: "JWT" })}.${part({
      iss: key.client_email,
      scope: "https://www.googleapis.com/auth/calendar.events.readonly",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })}`;
    jwt = `${head}.${b64(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pk, enc.encode(head)))}`;
  } catch {
    throw new CalendarError("cal_key");
  }
  const res = await call("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!res.ok || !body.access_token) {
    console.error("google token refused", res.status);
    throw new CalendarError("cal_key");
  }
  cached = { email: key.client_email, token: body.access_token, until: Date.now() + ((body.expires_in ?? 3600) - 120) * 1000 };
  return cached.token;
}

async function call(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(12_000) });
  } catch {
    throw new CalendarError("cal_down");
  }
}

type Item = { id: string; summary?: string; description?: string; location?: string; start?: { date?: string; dateTime?: string } };

async function list(raw: string | undefined, calendar: string, params: Record<string, string>) {
  const token = await accessToken(raw);
  const res = await call(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendar)}/events?${new URLSearchParams(params)}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (res.ok) return (await res.json()) as { summary?: string; items?: Item[] };
  if (res.status === 401) cached = null;
  console.error("google calendar refused", res.status);
  throw new CalendarError(res.status === 404 ? "cal_shared" : res.status === 403 ? "cal_api" : "cal_down");
}

/** Opens the calendar once and gives its name; fails with the reason when it cannot be read. */
export async function checkCalendar(raw: string | undefined, calendar: string): Promise<string> {
  const r = await list(raw, calendar, { maxResults: "1", fields: "summary,items(id,summary,start)" });
  return r.summary ?? calendar;
}

/** Google descriptions can hold HTML. */
const plain = (s = "") =>
  s
    .replace(/<br\s*\/?>|<\/(p|div|li)>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

const YEAR = 365 * 24 * 3600 * 1000;
/** The latest matching events, one per title and place. */
export async function searchCalendar(raw: string | undefined, calendar: string, q: string): Promise<CalendarEvent[]> {
  const now = Date.now();
  const r = await list(raw, calendar, {
    q,
    singleEvents: "true",
    orderBy: "startTime",
    timeMin: new Date(now - 5 * YEAR).toISOString(),
    timeMax: new Date(now + YEAR).toISOString(),
    timeZone: "America/New_York",
    maxResults: "2500",
    fields: "items(id,summary,description,location,start)",
  });
  const seen = new Set<string>();
  const out: CalendarEvent[] = [];
  for (const e of (r.items ?? []).reverse()) {
    const at = e.start?.dateTime ?? e.start?.date ?? "";
    const event = {
      id: e.id,
      title: (e.summary ?? "").trim().slice(0, 200),
      text: plain(e.description).slice(0, 3000),
      place: (e.location ?? "").trim().slice(0, 300),
      date: at.slice(0, 10),
      time: e.start?.dateTime ? at.slice(11, 16) : "",
    };
    const same = `${event.title}|${event.place}|${event.text}`.toLowerCase();
    if (!event.title || seen.has(same)) continue;
    seen.add(same);
    if (out.push(event) === 6) break;
  }
  return out;
}
