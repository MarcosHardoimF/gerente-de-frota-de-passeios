import { useEffect, useState, type ReactNode } from "react";
import { useT, type Lang } from "./i18n";
import { Icon } from "./ui";

type Theme = "light" | "dark";
const KEY = "jd-theme";
const current = (): Theme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

/** public/theme.js applies the same values before the first paint. */
function paint(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = theme === "dark" ? "#111317" : "#f4f5f7";
}

/** Two options with a thumb that slides between them. */
function Switch<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: [Opt<T>, Opt<T>] }) {
  return (
    <div className="switch" role="group" aria-label={label} data-second={value === options[1].value || undefined}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} aria-label={o.label} title={o.label} onClick={() => o.value !== value && onChange(o.value)}>
          {o.face}
        </button>
      ))}
    </div>
  );
}
type Opt<T> = { value: T; label: string; face: ReactNode };

export function Prefs() {
  const { lang, setLang, t } = useT();
  const [theme, setTheme] = useState(current);

  useEffect(() => {
    const device = matchMedia("(prefers-color-scheme: dark)");
    const follow = () => {
      try {
        if (localStorage.getItem(KEY)) return;
      } catch {
        // No saved choice can exist, so keep following the device.
      }
      const next = device.matches ? "dark" : "light";
      paint(next);
      setTheme(next);
    };
    device.addEventListener("change", follow);
    return () => device.removeEventListener("change", follow);
  }, []);

  const choose = (next: Theme) => {
    setTheme(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // The choice still applies until the page closes.
    }
    // Cross-fades the whole page at once; older browsers just switch.
    if (document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) document.startViewTransition(() => paint(next));
    else paint(next);
  };

  return (
    <div className="prefs">
      <Switch<Lang>
        label={t("language")}
        value={lang}
        onChange={setLang}
        options={[
          { value: "en", label: "English", face: "EN" },
          { value: "pt", label: "Português", face: "PT" },
        ]}
      />
      <Switch<Theme>
        label={t("theme")}
        value={theme}
        onChange={choose}
        options={[
          { value: "light", label: t("light"), face: <Icon.Sun /> },
          { value: "dark", label: t("dark"), face: <Icon.Moon /> },
        ]}
      />
    </div>
  );
}
