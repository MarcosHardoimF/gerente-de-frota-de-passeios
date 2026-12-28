import { useEffect } from "react";

const KEY = "jd-updated-to";
const script = (doc: Document) => doc.querySelector('script[type="module"][src]')?.getAttribute("src") ?? null;

/** Reloading must never throw away something on the screen: an open sheet or a filled field waits for next time. */
const inUse = () =>
  !!document.querySelector("dialog[open]") ||
  [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("form input, form textarea")].some((f) => f.value !== "");

/**
 * An app opened from the home screen can stay in memory for days. When the person comes back to it, this checks
 * whether a newer version was published and loads it.
 */
export function useAutoUpdate(hold: boolean) {
  useEffect(() => {
    if (hold) return;
    let live = true;
    let last = 0;
    const check = async () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 20_000) return;
      last = Date.now();
      try {
        const res = await fetch("/", { cache: "no-store", signal: AbortSignal.timeout(10_000) });
        if (!res.ok) return;
        const next = script(new DOMParser().parseFromString(await res.text(), "text/html"));
        if (!live || !next || next === script(document)) return;
        if (inUse()) {
          last = 0;
          return;
        }
        // At most one reload per version, so a stale cache can never cause a loop.
        if (sessionStorage.getItem(KEY) === next) return;
        sessionStorage.setItem(KEY, next);
        window.location.reload();
      } catch {
        // Offline or storage blocked: the current version keeps working.
      }
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [hold]);
}
