import { createSession, currentUser, safeEqual, sha256 } from "./auth";
import type { Env } from "./api";

/**
 * Sign-in with Google (OpenID Connect, authorization code with PKCE). Google only says who the person is:
 * an account opens the app only after its owner linked it from inside, with their password.
 */
const COOKIE = "__Host-jg";
const CALLBACK = "/api/google/callback";
const drop = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

export const googleReady = (env: Env) => !!env.GOOGLE_ID && !!env.GOOGLE_SECRET;

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = () => b64url(crypto.getRandomValues(new Uint8Array(32)));

/** `link` is the user who is linking an account; empty means signing in. */
export async function googleStart(env: Env, request: Request, link = ""): Promise<{ url: string; cookie: string }> {
  const [state, verifier, nonce] = [random(), random(), random()];
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_ID!,
    redirect_uri: new URL(request.url).origin + CALLBACK,
    response_type: "code",
    scope: "openid email",
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return { url: url.href, cookie: `${COOKIE}=${[state, verifier, nonce, link].join(".")}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600` };
}

type Claims = { iss?: string; aud?: string; exp?: number; nonce?: string; sub?: string; email?: string };

/** The token comes straight from Google over TLS, so its signature needs no second check; its contents do. */
async function identity(env: Env, origin: string, code: string, verifier: string, nonce: string): Promise<{ sub: string; email: string } | null> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_ID!,
      client_secret: env.GOOGLE_SECRET!,
      redirect_uri: origin + CALLBACK,
      grant_type: "authorization_code",
      code_verifier: verifier,
    }).toString(),
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    console.error("google refused", res.status);
    return null;
  }
  const { id_token } = (await res.json()) as { id_token?: string };
  const part = (id_token ?? "").split(".")[1] ?? "";
  const bytes = Uint8Array.from(atob(part.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const c = JSON.parse(new TextDecoder().decode(bytes)) as Claims;
  const good =
    (c.iss === "https://accounts.google.com" || c.iss === "accounts.google.com") &&
    c.aud === env.GOOGLE_ID &&
    (c.exp ?? 0) * 1000 > Date.now() &&
    safeEqual(c.nonce ?? "", nonce);
  return good && c.sub ? { sub: c.sub, email: (c.email ?? "").slice(0, 200) } : null;
}

/** Google sends the person back here. Always ends on the app, with a result the screen can explain. */
export async function handleGoogle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const back = (result: string, cookie?: string) => {
    const headers = new Headers({ location: result ? `/?google=${result}` : "/", "cache-control": "no-store", "referrer-policy": "no-referrer" });
    headers.append("set-cookie", drop);
    if (cookie) headers.append("set-cookie", cookie);
    return new Response(null, { status: 303, headers });
  };
  try {
    if (!googleReady(env)) return back("failed");
    const m = (request.headers.get("cookie") ?? "").match(/(?:^|;\s*)__Host-jg=([\w-]{43})\.([\w-]{43})\.([\w-]{43})\.([\w-]{0,80})(?:;|$)/);
    // Without the cookie from this same device, someone else may have started this sign-in.
    if (!m || !safeEqual(await sha256(m[1]), await sha256(url.searchParams.get("state") ?? ""))) return back("failed");
    const [, , verifier, nonce, link] = m;
    if (url.searchParams.get("error") === "access_denied") return back("");
    const code = url.searchParams.get("code");
    const who = code && (await identity(env, url.origin, code, verifier, nonce));
    if (!who) return back("failed");

    if (link) {
      const me = await currentUser(env.DB, request);
      if (!me || me.id !== link || me.must_change) return back("failed");
      const owner = await env.DB.prepare("SELECT id FROM users WHERE google_sub = ?").bind(who.sub).first<{ id: string }>();
      if (owner && owner.id !== me.id) return back("used");
      await env.DB.prepare("UPDATE users SET google_sub = ?, google_email = ? WHERE id = ?").bind(who.sub, who.email, me.id).run();
      return back("linked");
    }
    const user = await env.DB.prepare("SELECT id FROM users WHERE google_sub = ? AND active = 1 AND deleted_at IS NULL").bind(who.sub).first<{ id: string }>();
    return user ? back("", await createSession(env.DB, user.id)) : back("unknown");
  } catch (e) {
    console.error("google sign-in failed", e instanceof Error ? e.name : "unknown");
    return back("failed");
  }
}
