import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Alerts } from "./alerts";
import { TopBar } from "./auth";
import { Dashboard } from "./dashboard";
import { DaySheet } from "./day";
import { Garage } from "./garage";
import { Rides } from "./rides";
import { LogoLine } from "./logo";
import { More } from "./more";
import { useT, type Key } from "./i18n";
import { Btn, Icon, rpc } from "./ui";
import type { AdminData, Me } from "../shared";

export type Tab = "home" | "cars" | "rides" | "uber" | "more";
const TABS: { id: Tab; icon: keyof typeof Icon }[] = [
  { id: "home", icon: "Home" },
  { id: "cars", icon: "Car" },
  { id: "rides", icon: "Route" },
  { id: "uber", icon: "Taxi" },
  { id: "more", icon: "Menu" },
];

export function TabBar<T extends string>({ tabs, tab, setTab, badge, driver }: { driver?: boolean; tabs: { id: T; icon: keyof typeof Icon }[]; tab: T; setTab: (t: T) => void; badge?: Partial<Record<T, number>> }) {
  const { t } = useT();
  return (
    <nav className="tabs">
      <div className="brand">
        {driver ? (
          <LogoLine className="logo-line" />
        ) : (
          <>
            <img src="/photo.jpg" alt="" width={36} height={36} />
            DJ’s JOBS
          </>
        )}
      </div>
      {tabs.map((x) => {
        const I = Icon[x.icon];
        const n = badge?.[x.id];
        return (
          <button key={x.id} type="button" aria-current={tab === x.id ? "page" : undefined} onClick={() => setTab(x.id)}>
            <I />
            <span>{t(x.id as Key)}</span>
            {n ? <b>{n}</b> : null}
          </button>
        );
      })}
    </nav>
  );
}

/** Current month in Florida, matching the server's idea of today. */
export const nowMonth = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date()).slice(0, 7);

export function AdminApp({ me }: { me: Me }) {
  const { t } = useT();
  const [tab, setTab] = useState<Tab>("home");
  const [month, setMonth] = useState(nowMonth);
  const q = useQuery({
    queryKey: ["admin", month],
    queryFn: () => rpc<AdminData>("adminData", { month }),
    refetchInterval: 20_000,
    placeholderData: keepPreviousData,
  });
  // The daily reminder opens the app here, whether it was closed ("/?open=day") or already open (message).
  const [dayOpen, setDayOpen] = useState(() => new URLSearchParams(window.location.search).get("open") === "day");
  useEffect(() => {
    if (window.location.search) window.history.replaceState(null, "", "/");
    const on = (e: MessageEvent) => {
      if (e.data?.open !== "day") return;
      setMonth(nowMonth());
      setDayOpen(true);
    };
    navigator.serviceWorker?.addEventListener("message", on);
    return () => navigator.serviceWorker?.removeEventListener("message", on);
  }, []);
  const openDay = () => {
    setMonth(nowMonth());
    setDayOpen(true);
  };
  const [ride, setRide] = useState<string | null>(null);
  const go = (x: Tab, rideId: string | null = null) => {
    setRide(rideId);
    setTab(x);
    window.scrollTo(0, 0);
  };
  const d = q.data;
  const open = d?.rides.filter((r) => r.status === "open").length;
  return (
    <div className="shell">
      <TabBar tabs={TABS} tab={tab} setTab={(x) => go(x)} badge={{ rides: open }} />
      <main className="page" data-stale={q.isPlaceholderData || undefined}>
        <TopBar />
        {q.isError && (
          <div className="alert" role="alert">
            {t("offline")}{" "}
            <Btn kind="text" onClick={() => q.refetch()}>
              OK
            </Btn>
          </div>
        )}
        {!d ? (
          !q.isError && <div className="skeleton" aria-label={t("loading")} />
        ) : tab === "home" ? (
          <Dashboard d={d} month={month} setMonth={setMonth} go={go} openDay={openDay} />
        ) : tab === "cars" ? (
          <Garage key="turo" business="turo" d={d} month={month} setMonth={setMonth} />
        ) : tab === "uber" ? (
          <Garage key="uber" business="uber" d={d} month={month} setMonth={setMonth} />
        ) : tab === "rides" ? (
          <Rides key={ride} start={ride} d={d} month={month} setMonth={setMonth} />
        ) : (
          <More d={d} me={me} openDay={openDay} />
        )}
        {d && dayOpen ? <DaySheet d={d} onClose={() => setDayOpen(false)} /> : <Alerts ask={me.id} admin />}
      </main>
    </div>
  );
}
