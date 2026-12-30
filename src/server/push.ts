/** Web Push: VAPID (RFC 8292) and message encryption (RFC 8291), on Web Crypto only. */
import type { D1Database } from "@cloudflare/workers-types";
import { DAYS, money, time12, type Ride } from "../shared";

const enc = new TextEncoder();
type Bytes = Uint8Array<ArrayBuffer>;
const b64 = (b: ArrayBuffer | Bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string): Bytes => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const join = (...parts: Bytes[]): Bytes => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

/** Only the browsers' own push services: the server must never call an address a user made up. */
export function isPushService(endpoint: string): boolean {
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    return false;
  }
  return (
    u.protocol === "https:" &&
    !u.port &&
    !u.username &&
    (["fcm.googleapis.com", "web.push.apple.com", "updates.push.services.mozilla.com"].includes(u.hostname) ||
      u.hostname.endsWith(".push.apple.com") ||
      u.hostname.endsWith(".notify.windows.com"))
  );
}

/** The VAPID_KEY secret is a P-256 private key as JWK. */
export function publicKey(jwk?: string): string | null {
  if (!jwk) return null;
  const k = JSON.parse(jwk) as { x: string; y: string };
  return b64(join(new Uint8Array([4]), unb64(k.x), unb64(k.y)));
}

async function vapid(jwk: string, audience: string, subject: string): Promise<string> {
  const { kty, crv, x, y, d } = JSON.parse(jwk);
  const key = await crypto.subtle.importKey("jwk", { kty, crv, x, y, d }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const part = (o: unknown) => b64(enc.encode(JSON.stringify(o)));
  const head = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })}`;
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head));
  return `vapid t=${head}.${b64(sig)}, k=${publicKey(jwk)}`;
}

async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, bytes: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

export async function encrypt(text: string, p256dh: string, auth: string): Promise<Bytes> {
  const theirs = unb64(p256dh);
  const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const ours = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const peer = await crypto.subtle.importKey("raw", theirs, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: peer } as unknown as EcdhKeyDeriveParams, pair.privateKey, 256));
  const ikm = await hkdf(unb64(auth), shared, join(enc.encode("WebPush: info\0"), theirs, ours), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const body = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, join(enc.encode(text), new Uint8Array([2])));
  // Header: salt, record size 4096, key length, key.
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, new Uint8Array(body));
}

export type Alert = "on" | "offered" | "assigned" | "changed" | "cancelled" | "removed" | "accepted" | "declined" | "completed";
export type Lang = "en" | "pt";
/** What the phone shows; `open` names the screen a tap leads to. */
export type Payload = { title: string; body: string; tag: string; open?: string };
const DAYS_PT = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const TITLES: Record<Alert, Record<Lang, string>> = {
  on: { en: "Alerts are on", pt: "Avisos ativados" },
  offered: { en: "New ride: you earn {pay}", pt: "Corrida nova: você ganha {pay}" },
  assigned: { en: "A ride was assigned to you: {pay}", pt: "Uma corrida é sua: {pay}" },
  changed: { en: "Your ride was changed", pt: "Sua corrida foi alterada" },
  cancelled: { en: "Your ride was cancelled", pt: "Sua corrida foi cancelada" },
  removed: { en: "This ride is no longer yours", pt: "Esta corrida não é mais sua" },
  accepted: { en: "{who} accepted the ride", pt: "{who} aceitou a corrida" },
  declined: { en: "{who} declined the ride", pt: "{who} recusou a corrida" },
  completed: { en: "{who} completed the ride", pt: "{who} concluiu a corrida" },
};

type AlertRide = Pick<Ride, "id" | "date" | "time" | "pickup" | "dropoff" | "driver_cents">;

export function alertText(kind: Alert, lang: Lang, r?: AlertRide, who = ""): Payload {
  const title = TITLES[kind][lang].replace("{pay}", () => money(r?.driver_cents ?? 0)).replace("{who}", () => who);
  if (!r)
    return { title, body: lang === "pt" ? "Você será avisado por aqui." : "You will be told here.", tag: "alerts" };
  const [y, m, d] = r.date.split("-");
  const dow = new Date(Date.UTC(+y, +m - 1, +d)).getUTCDay();
  const day = lang === "pt" ? `${DAYS_PT[dow]}, ${d}/${m}` : `${DAYS[dow]} ${m}.${d}`;
  // Passenger name and phone stay out: this can show on a locked screen.
  return { title, body: `${day}, ${time12(r.time)}\n${r.pickup.slice(0, 120)} → ${r.dropoff.slice(0, 120)}`, tag: r.id };
}

type Sub = { endpoint: string; p256dh: string; auth: string; lang: Lang };
export type To = { users: string[] } | { admins: true } | { session: string };

/** Sends to every signed-in device of the recipients. Never throws: an alert must not break the action behind it. */
export async function notify(
  c: { db: D1Database; vapid?: string; origin: string },
  to: To,
  say: (lang: Lang) => Payload,
): Promise<void> {
  if (!c.vapid) return;
  const jwk = c.vapid;
  try {
    const [where, args] =
      "users" in to
        ? [`u.id IN (SELECT value FROM json_each(?2))`, [JSON.stringify(to.users)]]
        : "admins" in to
          ? [`u.role = 'admin'`, []]
          : [`s.token_hash = ?2`, [to.session]];
    const { results } = await c.db
      .prepare(
        `SELECT p.endpoint, p.p256dh, p.auth, p.lang FROM push_subs p JOIN sessions s ON s.token_hash = p.session
         JOIN users u ON u.id = s.user_id WHERE s.expires_at > ?1 AND u.active = 1 AND ${where} LIMIT 300`,
      )
      .bind(Date.now(), ...args)
      .all<Sub>();
    const tokens = new Map<string, Promise<string>>();
    await Promise.all(
      results.map(async (s) => {
        try {
          const aud = new URL(s.endpoint).origin;
          if (!tokens.has(aud)) tokens.set(aud, vapid(jwk, aud, c.origin));
          const res = await fetch(s.endpoint, {
            method: "POST",
            redirect: "manual",
            signal: AbortSignal.timeout(10_000),
            headers: {
              authorization: await tokens.get(aud)!,
              "content-encoding": "aes128gcm",
              "content-type": "application/octet-stream",
              ttl: "43200",
              urgency: "high",
            },
            body: await encrypt(JSON.stringify(say(s.lang)), s.p256dh, s.auth),
          });
          await res.body?.cancel();
          // The device removed the app or turned alerts off.
          if (res.status === 404 || res.status === 410)
            await c.db.prepare("DELETE FROM push_subs WHERE endpoint = ?").bind(s.endpoint).run();
          else if (!res.ok) console.error("push refused", res.status, new URL(s.endpoint).hostname);
        } catch (e) {
          console.error("push failed", e instanceof Error ? e.message : "unknown");
        }
      }),
    );
  } catch (e) {
    console.error("notify failed", e instanceof Error ? e.message : "unknown");
  }
}
