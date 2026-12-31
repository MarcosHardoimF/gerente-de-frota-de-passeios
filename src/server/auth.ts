import type { D1Database } from "@cloudflare/workers-types";
import type { Me } from "../shared";

const enc = new TextEncoder();
const hex = (b: ArrayBuffer | Uint8Array) =>
  Array.from(b instanceof Uint8Array ? b : new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (s: string) => new Uint8Array((s.match(/../g) ?? []).map((x) => parseInt(x, 16)));

export async function sha256(s: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// Workers caps one PBKDF2 call at 100k iterations, so run 6 chained rounds (600k in total).
const ROUNDS = 6;
async function derive(password: string, salt: Uint8Array<ArrayBuffer>): Promise<string> {
  let input: Uint8Array<ArrayBuffer> = enc.encode(password.normalize("NFKC"));
  for (let i = 0; i < ROUNDS; i++) {
    const key = await crypto.subtle.importKey("raw", input, "PBKDF2", false, ["deriveBits"]);
    input = new Uint8Array(
      await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 100_000 }, key, 256),
    );
  }
  return hex(input);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `${hex(salt)}:${await derive(password, salt)}`;
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  // Unknown users cost the same time as known ones.
  const [salt, hash] = (stored ?? `${"00".repeat(16)}:${"00".repeat(32)}`).split(":");
  const ok = safeEqual(await derive(password, unhex(salt)), hash);
  return ok && stored !== null;
}

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function randomCode(groups = 4, size = 5): string {
  const out: string[] = [];
  while (out.length < groups * size) {
    const b = crypto.getRandomValues(new Uint8Array(1))[0];
    if (b < 248) out.push(ALPHABET[b % 31]);
  }
  return Array.from({ length: groups }, (_, i) => out.slice(i * size, (i + 1) * size).join("")).join("-");
}
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

const COOKIE = "__Host-jd";
const MAX_AGE = 60 * 60 * 24 * 30;

export async function createSession(db: D1Database, userId: string): Promise<string> {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
    db
      .prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
      .bind(await sha256(token), userId, now + MAX_AGE * 1000),
  ]);
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${MAX_AGE}`;
}
export const clearCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

export async function tokenHash(request: Request): Promise<string | null> {
  const m = (request.headers.get("cookie") ?? "").match(/(?:^|;\s*)__Host-jd=([0-9a-f]{64})/);
  return m ? sha256(m[1]) : null;
}

export async function currentUser(db: D1Database, request: Request): Promise<Me | null> {
  const h = await tokenHash(request);
  if (!h) return null;
  return db
    .prepare(
      `SELECT u.id, u.role, u.name, u.username, u.phone, u.must_change, u.google_email FROM sessions s
       JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`,
    )
    .bind(h, Date.now())
    .first<Me>();
}

const WINDOW = 15 * 60 * 1000;
/** Counts this attempt first, so parallel guesses cannot slip under the limit. */
export async function tooManyAttempts(db: D1Database, request: Request, username: string): Promise<boolean> {
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const now = Date.now();
  const limits: [string, number][] = [
    [`ui:${username}:${ip}`, 8],
    [`ip:${ip}`, 40],
    [`u:${username}`, 60],
  ];
  await db.batch([
    db.prepare("DELETE FROM login_attempts WHERE at < ?").bind(now - WINDOW),
    ...limits.map(([k]) => db.prepare("INSERT INTO login_attempts (key, at) VALUES (?, ?)").bind(k, now)),
  ]);
  const counts = await db.batch<{ n: number }>(
    limits.map(([k]) => db.prepare("SELECT COUNT(*) AS n FROM login_attempts WHERE key = ?").bind(k)),
  );
  return counts.some((c, i) => (c.results[0]?.n ?? 0) > limits[i][1]);
}
export async function clearAttempts(db: D1Database, request: Request, username: string) {
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  await db.prepare("DELETE FROM login_attempts WHERE key = ?").bind(`ui:${username}:${ip}`).run();
}
