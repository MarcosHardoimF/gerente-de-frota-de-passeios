import { useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";
import Account from "@material-symbols/svg-400/outlined/account_circle.svg?react";
import Add from "@material-symbols/svg-400/outlined/add.svg?react";
import Call from "@material-symbols/svg-400/outlined/call.svg?react";
import Chat from "@material-symbols/svg-400/outlined/chat.svg?react";
import Check from "@material-symbols/svg-400/outlined/check.svg?react";
import Left from "@material-symbols/svg-400/outlined/chevron_left.svg?react";
import Right from "@material-symbols/svg-400/outlined/chevron_right.svg?react";
import Close from "@material-symbols/svg-400/outlined/close.svg?react";
import Copy from "@material-symbols/svg-400/outlined/content_copy.svg?react";
import Directions from "@material-symbols/svg-400/outlined/directions.svg?react";
import Car from "@material-symbols/svg-400/outlined/directions_car.svg?react";
import Moon from "@material-symbols/svg-400/outlined/dark_mode.svg?react";
import Edit from "@material-symbols/svg-400/outlined/edit.svg?react";
import Bell from "@material-symbols/svg-400/outlined/notifications.svg?react";
import Group from "@material-symbols/svg-400/outlined/group.svg?react";
import Home from "@material-symbols/svg-400/outlined/home.svg?react";
import Sms from "@material-symbols/svg-400/outlined/sms.svg?react";
import Sun from "@material-symbols/svg-400/outlined/light_mode.svg?react";
import Taxi from "@material-symbols/svg-400/outlined/local_taxi.svg?react";
import Menu from "@material-symbols/svg-400/outlined/menu.svg?react";
import Payments from "@material-symbols/svg-400/outlined/payments.svg?react";
import Photo from "@material-symbols/svg-400/outlined/photo_camera.svg?react";
import Route from "@material-symbols/svg-400/outlined/route.svg?react";
import { useT, type Key } from "./i18n";
import type { OpName } from "../server/api";
import { addMonths } from "../shared";

export const Icon = { Account, Add, Bell, Call, Chat, Check, Left, Right, Close, Copy, Directions, Car, Edit, Group, Home, Taxi, Menu, Payments, Photo, Route, Sms, Sun, Moon };

export class RpcError extends Error {}
export async function rpc<T = unknown>(op: OpName, args: unknown = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api/rpc", {
      method: "POST",
      headers: { "content-type": "application/json", "x-jobs-dj": "1" },
      body: JSON.stringify({ op, args }),
      signal: AbortSignal.timeout(25_000),
      // Sent as the phone switches to Messages or WhatsApp.
      keepalive: op === "offerRide",
    });
  } catch {
    throw new RpcError("network");
  }
  const body = (await res.json().catch(() => ({}))) as { data?: T; error?: string };
  if (!res.ok) throw new RpcError(body.error ?? "server");
  return body.data as T;
}

const ToastCtx = createContext<(msg: string, bad?: boolean) => void>(() => {});
export function ToastHost({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<{ text: string; bad?: boolean; n: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!msg) return;
    // Re-opening the popover keeps it above any sheet opened since.
    const el = ref.current;
    el?.hidePopover?.();
    el?.showPopover?.();
    const id = setTimeout(() => setMsg(null), msg.bad ? 5000 : 2200);
    return () => clearTimeout(id);
  }, [msg]);
  return (
    <ToastCtx.Provider value={(text, bad) => setMsg({ text, bad, n: Date.now() })}>
      {children}
      <div ref={ref} popover="manual" className="toast" role="status" data-bad={msg?.bad || undefined} data-on={!!msg || undefined}>
        {msg?.text}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** Runs a server action with one shared pattern: busy state, refresh, message. */
export function useAct() {
  const qc = useQueryClient();
  const toast = useToast();
  const { err } = useT();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const act = async <T,>(op: OpName, args: unknown, done?: string): Promise<T | null> => {
    if (lock.current) return null;
    lock.current = true;
    setBusy(true);
    try {
      const r = await rpc<T>(op, args);
      // Two people can share a phone: nothing loaded for one may show up for the other.
      if (op === "login" || op === "logout" || op === "recover") qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
      await qc.invalidateQueries();
      if (done) toast(done);
      return r;
    } catch (e) {
      const code = e instanceof RpcError ? e.message : "generic";
      toast(err(code), true);
      if (code === "signed_out" || code === "taken" || code === "must_change") void qc.invalidateQueries();
      return null;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return { act, busy };
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "main" | "soft" | "text" | "danger" };
export function Btn({ kind = "main", className = "", type = "button", ...p }: BtnProps) {
  return <button type={type} className={`btn btn-${kind} ${className}`} {...p} />;
}

/** Destructive or final actions ask for a second tap instead of a dialog. */
export function ConfirmBtn({ children, confirm, onConfirm, kind = "text", disabled }: { children: ReactNode; confirm: string; onConfirm: () => void; kind?: BtnProps["kind"]; disabled?: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const id = setTimeout(() => setArmed(false), 3500);
    return () => clearTimeout(id);
  }, [armed]);
  return (
    <Btn
      kind={armed && kind === "text" ? "danger" : kind}
      disabled={disabled}
      onClick={() => {
        if (armed) onConfirm();
        setArmed(!armed);
      }}
    >
      {armed ? confirm : children}
    </Btn>
  );
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useT();
  const hid = useId();
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) {
      d.showModal();
      // Otherwise the browser puts focus, and its ring, on the close button.
      head.current?.focus({ preventScroll: true });
    }
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={hid}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header className="sheet-head">
        <h2 id={hid} ref={head} tabIndex={-1}>
          {title}
        </h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t("close")}>
          <Icon.Close />
        </button>
      </header>
      <div className="sheet-body">{children}</div>
    </dialog>
  );
}

export function Form({ onSubmit, children, busy, label, again }: { onSubmit: (again: boolean) => void; children: ReactNode; busy: boolean; label: string; again?: string }) {
  const toast = useToast();
  const { t } = useT();
  const [tried, setTried] = useState(false);
  return (
    <form
      noValidate
      className="form"
      data-tried={tried || undefined}
      onSubmit={(e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        setTried(true);
        const bad = e.currentTarget.querySelector<HTMLElement>(":invalid:not(fieldset)");
        if (bad) {
          bad.focus();
          toast(t("required"), true);
          return;
        }
        setTried(false);
        onSubmit((e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "again");
      }}
    >
      {children}
      <Btn type="submit" disabled={busy} className="wide">
        {label}
      </Btn>
      {again && (
        <Btn type="submit" value="again" kind="soft" disabled={busy} className="wide">
          {again}
        </Btn>
      )}
    </form>
  );
}

type FieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & { label: string; hint?: string; value: string; onChange: (v: string) => void };
export function Field({ label, hint, value, onChange, required, ...p }: FieldProps) {
  const { t } = useT();
  const hid = useId();
  return (
    <label className="field">
      <span>
        {label}
        {!required && <em> {t("optional")}</em>}
      </span>
      <input value={value} required={required} aria-describedby={hint ? hid : undefined} onChange={(e) => onChange(e.target.value)} {...p} />
      {hint && <small id={hid}>{hint}</small>}
    </label>
  );
}
export function Area({ label, value, onChange, placeholder, max = 500 }: { max?: number; label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  const { t } = useT();
  return (
    <label className="field">
      <span>
        {label} <em>{t("optional")}</em>
      </span>
      <textarea rows={2} maxLength={max} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
export function MoneyField({ label, hint, value, onChange, required }: { label: string; hint?: string; value: string; onChange: (v: string) => void; required?: boolean }) {
  return (
    <div className="money">
      <Field label={label} hint={hint} value={value} onChange={onChange} required={required} inputMode="decimal" placeholder="0" autoComplete="off" pattern="\s*\$?[\d.,\s]*\d[\d.,\s]*" maxLength={12} />
    </div>
  );
}
export function Pick({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
    </label>
  );
}
export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
export function Seg<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[]; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
          {o.count ? <b>{o.count}</b> : null}
        </button>
      ))}
    </div>
  );
}
export function MonthNav({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const { month: fmt, t } = useT();
  return (
    <div className="month">
      <button type="button" className="icon-btn" aria-label={t("prev_month")} onClick={() => setMonth(addMonths(month, -1))}>
        <Icon.Left />
      </button>
      <span aria-live="polite">{fmt(month)}</span>
      <button type="button" className="icon-btn" aria-label={t("next_month")} onClick={() => setMonth(addMonths(month, 1))}>
        <Icon.Right />
      </button>
    </div>
  );
}
export function Empty({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {hint && <p>{hint}</p>}
      {children}
    </div>
  );
}
export function CopyBtn({ text, label }: { text: string; label: Key }) {
  const toast = useToast();
  const { t } = useT();
  return (
    <Btn
      kind="soft"
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => toast(t("copied")),
          () => toast(t("e_generic"), true),
        )
      }
    >
      <Icon.Copy /> {t(label)}
    </Btn>
  );
}

/** Ten-digit numbers are treated as US numbers; others must include the country code. */
function intlDigits(phone: string) {
  const n = phone.replace(/\D/g, "");
  return n.length === 10 ? `1${n}` : n;
}
/** Text message (opens Messages on an iPhone) and WhatsApp, both with the text already written. */
export function MessageLinks({ phone, text, whatsapp = text, onSend }: { phone: string; text: string; whatsapp?: string; onSend?: () => void }) {
  const { t } = useT();
  if (!phone) return null;
  const n = intlDigits(phone);
  return (
    <>
      {/* "?&body=" is the form both iPhone and Android accept. */}
      <a className="btn btn-soft" href={`sms:+${n}?&body=${encodeURIComponent(text)}`} onClick={onSend}>
        <Icon.Sms /> {t("text_message")}
      </a>
      <a className="btn btn-soft" href={`https://wa.me/${n}?text=${encodeURIComponent(whatsapp)}`} target="_blank" rel="noreferrer" onClick={onSend}>
        <Icon.Chat /> {t("whatsapp")}
      </a>
    </>
  );
}
export const telLink = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;
export const mapLink = (to: string) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(to)}`;

export async function photoToJpeg(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const W = 960;
    const H = 600;
    const k = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const w = img.naturalWidth * k;
    const h = img.naturalHeight * k;
    c.getContext("2d")!.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
    return c.toDataURL("image/jpeg", 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}
