import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Alerts } from "./alerts";
import { PasswordForm } from "./auth";
import { useT } from "./i18n";
import { Btn, CopyBtn, Empty, Field, Form, Icon, Sheet, Toggle, useAct, MessageLinks, rpc } from "./ui";
import { hasAccess, type AdminData, type Driver, type Me } from "../shared";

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

export function More({ d, me }: { d: AdminData; me: Me }) {
  const { t } = useT();
  const [edit, setEdit] = useState<{ role: Role; v: Driver | null } | null>(null);
  return (
    <>
      <header className="title">
        <h1>{t("more")}</h1>
      </header>
      <People role="driver" list={d.drivers} me={me} onEdit={(v) => setEdit({ role: "driver", v })} />
      <People role="admin" list={d.admins} me={me} onEdit={(v) => setEdit({ role: "admin", v })} />
      <CalendarCard />
      <AccountCard me={me} />
      {edit && <UserSheet role={edit.role} v={edit.v} onClose={() => setEdit(null)} />}
    </>
  );
}

function CalendarCard() {
  const { t } = useT();
  const { act, busy } = useAct();
  const [id, setId] = useState("");
  const q = useQuery({ queryKey: ["calendar"], queryFn: () => rpc<{ robot: string | null; calendar: string | null }>("calendar") }).data;
  if (!q) return null;
  return (
    <section className="card">
      <h2>{t("calendar")}</h2>
      <p className="muted">{t("cal_intro")}</p>
      {!q.robot ? (
        <p>{t("cal_setup")}</p>
      ) : q.calendar ? (
        <>
          <p>
            {t("cal_on")} <strong className="break">{q.calendar}</strong>
          </p>
          <Btn kind="soft" disabled={busy} onClick={() => act("setCalendar", { calendar: "" })}>
            {t("cal_off")}
          </Btn>
        </>
      ) : (
        <>
          <p>{t("cal_robot")}</p>
          <strong className="break">{q.robot}</strong>
          <CopyBtn text={q.robot} label="cal_copy" />
          <Form busy={busy} label={t("cal_connect")} onSubmit={() => act("setCalendar", { calendar: id }, t("cal_ok"))}>
            <Field label={t("cal_id")} hint={t("cal_id_hint")} type="email" value={id} onChange={setId} required maxLength={200} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} />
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
    </Sheet>
  );
}
