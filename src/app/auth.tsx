import { useState } from "react";
import { useT } from "./i18n";
import { Logo, LogoLine } from "./logo";
import { Prefs } from "./theme";
import { Btn, CopyBtn, Field, Form, useAct } from "./ui";
import type { Me } from "../shared";

/** Sits at the top of every signed-in screen. */
export function TopBar({ driver = false }: { driver?: boolean }) {
  return (
    <div className="topbar">
      <span className="topbar-brand">
        {driver ? (
          <LogoLine className="logo-line" />
        ) : (
          <>
            <img src="/photo.jpg" alt="" width={36} height={36} />
            DJ’s JOBS
          </>
        )}
      </span>
      <Prefs />
    </div>
  );
}

/** Google asks for its own four-colour mark on this button. */
export function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

export function AuthScreen({ ready, google, onRecovery }: { ready: boolean; google: boolean; onRecovery: (code: string) => void }) {
  const { t } = useT();
  const { act, busy } = useAct();
  const [mode, setMode] = useState<"login" | "recover">("login");
  const [name, setName] = useState("");
  const [user, setUser] = useState("");
  const [pass, setPass] = useState("");
  const [code, setCode] = useState("");
  const view = ready ? mode : "setup";

  const submit = async () => {
    if (view === "login") {
      await act("login", { username: user, password: pass });
      return;
    }
    const r =
      view === "setup"
        ? await act<{ recovery: string }>("setup", { code, name, username: user, password: pass })
        : await act<{ recovery: string }>("recover", { code, username: user, password: pass });
    if (r) onRecovery(r.recovery);
  };

  return (
    <main className="auth">
      <h1>
        <Logo className="auth-logo" />
      </h1>
      {view !== "login" && (
        <div className="auth-intro">
          <h2>{t(view === "setup" ? "setup_title" : "recover_title")}</h2>
          {view === "setup" && <p>{t("setup_hint")}</p>}
        </div>
      )}
      <Form key={view} onSubmit={submit} busy={busy} label={t(view === "login" ? "signin" : view === "setup" ? "create_account" : "save")}>
        {view !== "login" && (
          <Field label={t(view === "setup" ? "activation" : "recovery_code")} value={code} onChange={setCode} required autoCapitalize="characters" autoCorrect="off" autoComplete="off" spellCheck={false} />
        )}
        {view === "setup" && <Field label={t("your_name")} value={name} onChange={setName} required autoComplete="name" maxLength={80} />}
        <Field
          label={t("user")}
          value={user}
          onChange={setUser}
          required
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="username"
          {...(view === "setup" ? { hint: t("user_hint"), pattern: "\\s*[A-Za-z0-9._@+\\-]{3,60}\\s*" } : {})}
        />
        <Field
          label={t(view === "recover" ? "new_password" : "password")}
          type="password"
          value={pass}
          onChange={setPass}
          required
          autoComplete={view === "login" ? "current-password" : "new-password"}
          {...(view !== "login" ? { minLength: 8, hint: t("pass_hint") } : {})}
        />
      </Form>
      {google && view === "login" && (
        <Btn
          kind="soft"
          className="wide"
          disabled={busy}
          onClick={async () => {
            const r = await act<{ url: string }>("googleLogin", {});
            if (r) location.assign(r.url);
          }}
        >
          <GoogleMark /> {t("google_signin")}
        </Btn>
      )}
      {ready && (
        <Btn kind="text" onClick={() => setMode(mode === "login" ? "recover" : "login")}>
          {t(mode === "login" ? "forgot" : "back")}
        </Btn>
      )}
      {view === "login" && <p className="muted small">{t("driver_forgot")}</p>}
      <Prefs />
    </main>
  );
}

export function RecoveryScreen({ code, onDone }: { code: string; onDone: () => void }) {
  const { t } = useT();
  return (
    <main className="auth">
      <h1>{t("recovery_title")}</h1>
      <p>{t("recovery_body")}</p>
      <output className="code">{code}</output>
      <CopyBtn text={code} label="recovery_code" />
      <Btn className="wide" onClick={onDone}>
        {t("saved_it")}
      </Btn>
    </main>
  );
}

export function PasswordForm({ onDone }: { onDone?: (recovery: string | null) => void }) {
  const { t } = useT();
  const { act, busy } = useAct();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  return (
    <Form
      busy={busy}
      label={t("change_password")}
      onSubmit={async () => {
        const r = await act<{ recovery: string | null }>("changePassword", { current, password }, t("password_changed"));
        if (r) onDone?.(r.recovery);
      }}
    >
      <Field label={t("current_password")} type="password" value={current} onChange={setCurrent} required autoComplete="current-password" />
      <Field label={t("new_password")} type="password" value={password} onChange={setPassword} required minLength={8} hint={t("pass_hint")} autoComplete="new-password" />
    </Form>
  );
}

export function FirstPassword({ me, onRecovery }: { me: Me; onRecovery: (code: string | null) => void }) {
  const { t } = useT();
  const { act } = useAct();
  return (
    <main className="auth">
      <Logo className="auth-logo" />
      <h1>{t("first_password")}</h1>
      <p>
        {me.name}. {t("first_password_hint")}
      </p>
      <PasswordForm onDone={onRecovery} />
      <Btn kind="text" onClick={() => act("logout", {})}>
        {t("signout")}
      </Btn>
    </main>
  );
}
