import type { ExecutionContext, Fetcher, ScheduledController } from "@cloudflare/workers-types";
import { handleCalendar, handleImage, handleRpc, type Env } from "./api";
import { handleGoogle } from "./google";
import { sendReminders } from "./reminder";

/** Only / and /api/* reach this Worker; Cloudflare serves everything else from dist/ (see wrangler.jsonc). */
export default {
  async fetch(request: Request, env: Env & { ASSETS: Fetcher }, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;
    if (url.protocol === "http:" && url.hostname !== "localhost") {
      url.protocol = "https:";
      return Response.redirect(url.href, 301);
    }
    if (pathname === "/") return (await env.ASSETS.fetch(request.url, { headers: [...request.headers] })) as unknown as Response;
    const img = pathname.match(/^\/api\/img\/([\w-]{1,80})$/);
    let res: Response;
    if (pathname === "/api/rpc" && request.method === "POST") res = await handleRpc(request, env, (p) => ctx.waitUntil(p));
    else if (img && request.method === "GET") res = await handleImage(request, env, img[1]);
    else if (pathname === "/api/calendar" && request.method === "GET") res = await handleCalendar(request, env);
    else if (pathname === "/api/google/callback" && request.method === "GET") res = await handleGoogle(request, env);
    else res = new Response("Not found", { status: 404 });
    res.headers.set("x-content-type-options", "nosniff");
    res.headers.set("strict-transport-security", "max-age=63072000; includeSubDomains");
    res.headers.set("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
    return res;
  },
  async scheduled(event: ScheduledController, env: Env): Promise<void> {
    await sendReminders({ db: env.DB, vapid: env.VAPID_KEY, origin: env.ORIGIN ?? "https://localhost" }, new Date(event.scheduledTime));
  },
};
