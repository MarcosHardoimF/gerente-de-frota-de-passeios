import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useT } from "./i18n";
import { Btn, Icon, rpc, RpcError, useToast } from "./ui";

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const standalone = () => window.matchMedia("(display-mode: standalone)").matches;
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);
const keyBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const sameKey = (a: ArrayBuffer | null, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);

async function current(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration();
  return reg && Notification.permission === "granted" ? reg.pushManager.getSubscription() : null;
}
const save = (s: PushSubscription, lang: string, first: boolean) => {
  const j = s.toJSON();
  return rpc("alertsOn", { endpoint: s.endpoint, p256dh: j.keys?.p256dh, auth: j.keys?.auth, lang, first });
};

/** `prompt` shows only while alerts are off, for the top of a screen; otherwise it is the settings card. */
export function Alerts({ prompt = false }: { prompt?: boolean }) {
  const { t, err, lang } = useT();
  const toast = useToast();
  const key = useQuery({ queryKey: ["alertsKey"], queryFn: () => rpc<{ key: string | null }>("alertsKey"), staleTime: Infinity }).data?.key;
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  // Opening the app re-registers this device, so alerts follow the person who is signed in and their language.
  useEffect(() => {
    if (!key) return;
    if (!supported()) return setOn(false);
    let live = true;
    void (async () => {
      try {
        const s = await current();
        if (s) await save(s, lang, false);
        if (live) setOn(!!s);
      } catch {
        if (live) setOn(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [key, lang]);

  if (!key || on === null || (prompt && on)) return null;

  const turnOn = async () => {
    setBusy(true);
    try {
      // Safari only shows the question when it is asked straight from the tap.
      if ((await Notification.requestPermission()) !== "granted") return toast(t("alerts_blocked"), true);
      await navigator.serviceWorker.register("/sw.js");
      const reg = await navigator.serviceWorker.ready;
      const k = keyBytes(key);
      let s = await reg.pushManager.getSubscription();
      if (s && !sameKey(s.options.applicationServerKey, k)) {
        await s.unsubscribe();
        s = null;
      }
      s ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k });
      await save(s, lang, true);
      setOn(true);
    } catch (e) {
      toast(err(e instanceof RpcError ? e.message : "generic"), true);
    } finally {
      setBusy(false);
    }
  };
  const turnOff = async () => {
    setBusy(true);
    try {
      const s = await current();
      if (s) {
        await rpc("alertsOff", { endpoint: s.endpoint });
        await s.unsubscribe();
      }
      setOn(false);
    } catch (e) {
      toast(err(e instanceof RpcError ? e.message : "generic"), true);
    } finally {
      setBusy(false);
    }
  };

  const needsInstall = isIos() && !standalone();
  const blocked = supported() && Notification.permission === "denied";
  const can = supported() && !blocked && !needsInstall;
  return (
    <section className="card">
      <h2 className="with-icon">
        <Icon.Bell /> {t("alerts")}
      </h2>
      <p className="muted">
        {t(on ? "alerts_on" : needsInstall ? "alerts_install" : !supported() ? "alerts_unsupported" : blocked ? "alerts_blocked" : "alerts_off")}
      </p>
      {on ? (
        <Btn kind="soft" disabled={busy} onClick={turnOff}>
          {t("alerts_turn_off")}
        </Btn>
      ) : (
        can && (
          <Btn disabled={busy} onClick={turnOn}>
            {t("alerts_turn_on")}
          </Btn>
        )
      )}
    </section>
  );
}
