import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Alerts } from "./alerts";
import { GoogleMark, PasswordForm } from "./auth";
import { ReminderCard } from "./day";
import { useT } from "./i18n";
import { Btn, ConfirmBtn, CopyBtn, Empty, Field, Form, Icon, Sheet, Toggle, useAct, MessageLinks, rpc } from "./ui";
import { hasAccess, type AdminData, type Driver, type Me } from "../shared";

/** Appears only when Google sign-in is set up on the server. */
function GoogleCard({ me }: { me: Me }) {
  const { t } = useT();
  const { act, busy } = useAct();
  const [ask, setAsk] = useState(false);
  const [password, setPassword] = useState("");
  const q = useQuery({ queryKey: ["me"], queryFn: () => rpc<{ google: boolean }>("me"), staleTime: Infinity });
  if (!q.data?.google) return null;
  return (
    <section className="card">
      <h2>{t("google_title")}</h2>
      {me.google_email === null ? (
        <>
          <p className="muted">{t("google_hint")}</p>
          <Btn kind="soft" className="wide" onClick={() => setAsk(true)}>
            <GoogleMark /> {t("google_link")}
          </Btn>
        </>
      ) : (
        <>
          <p className="muted">
            {t("google_on")} <strong className="email">{me.google_email}</strong>
          </p>
          <ConfirmBtn kind="soft" confirm={t("google_unlink_sure")} disabled={busy} onConfirm={() => act("googleUnlink", {}, t("google_off"))}>
            {t("google_unlink")}
          </ConfirmBtn>
        </>
      )}
      {ask && (
        <Sheet title={t("google_link")} onClose={() => setAsk(false)}>
          <Form
            busy={busy}
            label={t("google_go")}
            onSubmit={async () => {
              const r = await act<{ url: string }>("googleLink", { password });
              if (r) location.assign(r.url);
            }}
          >
            <Field label={t("current_password")} type="password" value={password} onChange={setPassword} required autoComplete="current-password" hint={t("google_why")} />
          </Form>
        </Sheet>
      )}
    </section>
  );
}

export function AccountCard({ me }: { me: Me }) {
  const { t } = useT();
  const { act, busy } = useAct();
  const [pw, setPw] = useState(false);
  return (
    <>
      <Alerts />
      <section className="card">
        <h2>{t("install")}</h2>
        <p className="muted">{t("install_steps")}</p>
      </section>
      <section className="card">
        <h2>{t("account")}</h2>
        <p className="muted">
          {me.name} · {me.username}
        </p>
        <div className="pair">
          <Btn kind="soft" onClick={() => setPw(true)}>
            {t("change_password")}
          </Btn>
          <Btn kind="soft" disabled={busy} onClick={() => act("logout", {})}>
            {t("signout")}
          </Btn>
        </div>
      </section>
      <GoogleCard me={me} />
      {pw && (
        <Sheet title={t("change_password")} onClose={() => setPw(false)}>
          <PasswordForm onDone={() => setPw(false)} />
        </Sheet>
      )}
    </>
  );
}

type Role = "driver" | "admin";

function People({ role, list, me, onEdit }: { role: Role; list: Driver[]; me: Me; onEdit: (v: Driver | null) => void }) {
  const { t } = useT();
  const admin = role === "admin";
  return (
    <section className="card">
      <div className="card-head">
        <h2>{t(admin ? "admins" : "drivers")}</h2>
        <Btn kind="soft" onClick={() => onEdit(null)}>
          <Icon.Add /> {t("add")}
        </Btn>
      </div>
      {admin && <p className="muted small">{t("admins_hint")}</p>}
      {list.length === 0 && <Empty title={t("no_drivers")} />}
      <ul className="rows">
        {list.map((v) => {
          const self = v.id === me.id;
          return (
            <li key={v.id}>
              <button type="button" className="row" disabled={self} onClick={() => onEdit(v)}>
                <Icon.Account />
                <span className="grow">
                  <strong>{v.name}</strong>
                  <small>{[self && t("you"), v.vehicle, v.phone, !v.active && t("inactive")].filter(Boolean).join(" · ") || (hasAccess(v.username) ? v.username : "")}</small>
                </span>
                {!self && <Icon.Right />}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function More({ d, me, openDay }: { d: AdminData; me: Me; openDay: () => void }) {
  const { t } = useT();
  const [edit, setEdit] = useState<{ role: Role; v: Driver | null } | null>(null);
  return (
    <>
      <header className="title">
        <h1>{t("more")}</h1>
      </header>
      <People role="driver" list={d.drivers.filter((v) => !v.deleted)} me={me} onEdit={(v) => setEdit({ role: "driver", v })} />
      <People role="admin" list={d.admins} me={me} onEdit={(v) => setEdit({ role: "admin", v })} />
      <CalendarCard />
      <ReminderCard d={d} me={me} onOpen={openDay} />
      <AccountCard me={me} />
      {edit && <UserSheet role={edit.role} v={edit.v} onClose={() => setEdit(null)} />}
    </>
  );
}

function CalendarCard() {
  const { t } = useT();
  const { act, busy } = useAct();
  const [link, setLink] = useState("");
  const q = useQuery({ queryKey: ["calendar"], queryFn: () => rpc<{ name: string | null }>("calendar") }).data;
  if (!q) return null;
  return (
    <section className="card">
      <h2>{t("calendar")}</h2>
      <p className="muted">{t("cal_intro")}</p>
      {q.name ? (
        <>
          <p>
            {t("cal_on")} <strong className="break">{q.name}</strong>
          </p>
          <Btn kind="soft" disabled={busy} onClick={() => act("setCalendar", { link: "" })}>
            {t("cal_off")}
          </Btn>
        </>
      ) : (
        <>
          <ol className="steps">
            <li>{t("cal_how1")}</li>
            <li>{t("cal_how2")}</li>
            <li>{t("cal_how3")}</li>
            <li>{t("cal_how4")}</li>
          </ol>
          <a className="btn btn-soft" href="https://calendar.google.com/calendar/u/0/r/settings" target="_blank" rel="noreferrer">
            {t("cal_open")}
          </a>
          <Form busy={busy} label={t("cal_connect")} onSubmit={async () => void ((await act("setCalendar", { link }, t("cal_ok"))) && setLink(""))}>
            <Field label={t("cal_link")} hint={t("cal_link_hint")} type="password" value={link} onChange={setLink} required maxLength={500} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} />
          </Form>
        </>
      )}
    </section>
  );
}

function UserSheet({ role, v, onClose }: { role: Role; v: Driver | null; onClose: () => void }) {
  const { t } = useT();
  const { act, busy } = useAct();
  const [f, setF] = useState({ name: v?.name ?? "", username: v && hasAccess(v.username) ? v.username : "", phone: v?.phone ?? "", vehicle: v?.vehicle ?? "", active: v ? !!v.active : true });
  // Drivers normally get rides by message, so a sign-in is only made when asked for.
  const had = role === "admin" || (!!v && hasAccess(v.username));
  const [access, setAccess] = useState(had);
  const [temp, setTemp] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (x: string | boolean) => setF((o) => ({ ...o, [k]: x }));
  const save = async (reset: boolean) => {
    const r = await act<{ temp: string | null }>("saveUser", { role, id: v?.id ?? null, ...f, username: access ? f.username : "", reset }, t("saved"));
    if (!r) return;
    if (r.temp) setTemp(r.temp);
    else onClose();
  };
  if (temp) {
    const user = f.username.trim().toLowerCase();
    const msg = `DJ’s CARS\n${window.location.origin}\n\nUsername: ${user}\nTemporary password: ${temp}`;
    return (
      <Sheet title={t("temp_title")} onClose={onClose}>
        <dl className="access">
          <dt>{t("user")}</dt>
          <dd>{user}</dd>
          <dt>{t("temp_password")}</dt>
          <dd>{temp}</dd>
        </dl>
        <p className="muted">{t("temp_hint")}</p>
        <div className="pair wrap">
          <MessageLinks phone={f.phone} text={msg} />
          <CopyBtn text={msg} label="copy_msg" />
        </div>
        <Btn className="wide" onClick={onClose}>
          {t("done")}
        </Btn>
      </Sheet>
    );
  }
  return (
    <Sheet title={t(role === "admin" ? (v ? "edit_admin" : "add_admin") : v ? "edit_driver" : "add_driver")} onClose={onClose}>
      <Form busy={busy} label={t("save")} onSubmit={() => save(false)}>
        <Field label={t("name")} value={f.name} onChange={set("name")} required maxLength={80} autoComplete="off" />
        <Field label={t("phone")} type="tel" value={f.phone} onChange={set("phone")} maxLength={40} autoComplete="off" />
        {role === "driver" && <Field label={t("vehicle")} value={f.vehicle} onChange={set("vehicle")} maxLength={80} placeholder="Black SUV" />}
        {!had && (
          <>
            <Toggle label={t("app_access")} checked={access} onChange={setAccess} />
            {!access && <p className="muted small">{t("app_access_hint")}</p>}
          </>
        )}
        {access && <Field label={t("user")} hint={t("user_hint")} value={f.username} onChange={set("username")} required autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} pattern="\s*[A-Za-z0-9._@+\-]{3,60}\s*" />}
        {v && <Toggle label={t(role === "admin" ? "active_admin" : "active_driver")} checked={f.active} onChange={set("active")} />}
      </Form>
      {v && had && (
        <Btn kind="text" disabled={busy} onClick={() => save(true)}>
          {t("reset_password")}
        </Btn>
      )}
      {v && role === "driver" && (
        <>
          <ConfirmBtn
            confirm={t("confirm_delete")}
            disabled={busy}
            onConfirm={async () => {
              if (await act("deleteDriver", { id: v.id }, t("deleted"))) onClose();
            }}
          >
            {t("delete_driver")}
          </ConfirmBtn>
          <p className="muted small center">{t("delete_driver_hint")}</p>
        </>
      )}
    </Sheet>
  );
}
