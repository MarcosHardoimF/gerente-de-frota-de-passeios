import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AuthScreen, FirstPassword, RecoveryScreen } from "./auth";
import { AdminApp } from "./admin";
import { DriverApp } from "./driver";
import { LangCtx, useT, type Lang } from "./i18n";
import { useAutoUpdate } from "./update";
import { Btn, rpc, ToastHost, useToast } from "./ui";
import type { Me } from "../shared";

export function App() {
  const [lang, set] = useState<Lang | null>(null);
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem("jd-lang");
    } catch {
      // Storage can be blocked; the browser language is used instead.
    }
    set(saved === "en" || saved === "pt" ? saved : navigator.language.startsWith("pt") ? "pt" : "en");
  }, []);
  useEffect(() => {
    if (lang) document.documentElement.lang = lang === "pt" ? "pt-BR" : "en";
  }, [lang]);
  if (!lang) return <div className="splash" />;
  const setLang = (l: Lang) => {
    set(l);
    try {
      localStorage.setItem("jd-lang", l);
    } catch {
      // The choice still applies until the page closes.
    }
  };
  return (
    <LangCtx.Provider value={{ lang, setLang }}>
      <ToastHost>
        <Gate />
      </ToastHost>
    </LangCtx.Provider>
  );
}

function Gate() {
  const { t } = useT();
  const toast = useToast();
  // Back from Google: say what happened once, and leave a clean address.
  useEffect(() => {
    const result = new URLSearchParams(location.search).get("google");
    if (!result) return;
    history.replaceState(null, "", "/");
    if (result === "linked") toast(t("google_linked"));
    else toast(t(result === "unknown" ? "google_unknown" : result === "used" ? "google_used" : "google_failed"), true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [recovery, setRecovery] = useState<string | null>(null);
  // The recovery code is shown only once, so nothing may reload that screen.
  useAutoUpdate(recovery !== null);
  const q = useQuery({
    queryKey: ["me"],
    queryFn: () => rpc<{ me: Me | null; ready: boolean; google: boolean }>("me"),
    refetchInterval: 5 * 60_000,
  });
  if (recovery) return <RecoveryScreen code={recovery} onDone={() => setRecovery(null)} />;
  if (!q.data)
    return q.isError ? (
      <main className="auth">
        <p>{t("offline")}</p>
        <Btn onClick={() => q.refetch()}>OK</Btn>
      </main>
    ) : (
      <div className="splash" aria-label={t("loading")} />
    );
  const { me, ready, google } = q.data;
  if (!me) return <AuthScreen ready={ready} google={google} onRecovery={setRecovery} />;
  if (me.must_change) return <FirstPassword me={me} onRecovery={setRecovery} />;
  return me.role === "admin" ? <AdminApp key={me.id} me={me} /> : <DriverApp key={me.id} me={me} />;
}
