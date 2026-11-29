"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/icons/icon";
import {
  THEME_LABELS,
  themeCookieString,
  type ResolvedTheme,
  type ThemePreference,
} from "@/lib/theme";

function systemTheme(): ResolvedTheme {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Aplica a preferência na hora (sem ida ao servidor) e grava o cookie lido no próximo request. */
export function applyThemePreference(preference: ThemePreference): void {
  const root = document.documentElement;
  if (preference === "system") delete root.dataset["theme"];
  else root.dataset["theme"] = preference;
  document.cookie = themeCookieString(preference, window.location.protocol === "https:");
  window.dispatchEvent(new CustomEvent<ThemePreference>(THEME_EVENT, { detail: preference }));
}

const THEME_EVENT = "pa-theme-change";

/** Mantém em sincronia os controles de tema da página (barra lateral, gaveta e Aparência). */
function useThemePreference(
  initial: ThemePreference,
): [ThemePreference, (p: ThemePreference) => void] {
  const [preference, setPreference] = useState<ThemePreference>(initial);
  useEffect(() => {
    const onChange = (e: Event) => setPreference((e as CustomEvent<ThemePreference>).detail);
    window.addEventListener(THEME_EVENT, onChange);
    return () => window.removeEventListener(THEME_EVENT, onChange);
  }, []);
  return [preference, applyThemePreference];
}

function useResolvedTheme(preference: ThemePreference): ResolvedTheme | null {
  const [system, setSystem] = useState<ResolvedTheme | null>(null);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystem(systemTheme());
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return preference === "system" ? system : preference;
}

const OPTIONS: ReadonlyArray<{ value: ResolvedTheme; icon: "sun" | "moon"; label: string }> = [
  { value: "light", icon: "sun", label: "Tema claro" },
  { value: "dark", icon: "moon", label: "Tema escuro" },
];

/** Alternador sol/lua (barra superior no desktop, gaveta no celular). */
export function ThemeToggle({ initial }: { readonly initial: ThemePreference }) {
  const [preference, choose] = useThemePreference(initial);
  const resolved = useResolvedTheme(preference);

  return (
    <div
      role="group"
      aria-label="Tema"
      className="inline-flex rounded-lg border border-border bg-surface-2 p-0.5"
    >
      {OPTIONS.map((o) => {
        const active = resolved === o.value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            aria-label={o.label}
            title={o.label}
            onClick={() => choose(o.value)}
            className={`inline-flex size-8 items-center justify-center rounded-md transition-colors ${
              active
                ? "bg-surface text-text shadow-[var(--shadow-card)] ring-1 ring-border"
                : "text-muted hover:text-text"
            }`}
          >
            <Icon name={o.icon} size={16} />
          </button>
        );
      })}
    </div>
  );
}

/** Escolha completa (claro, escuro, sistema) usada em Configurações › Aparência. */
export function ThemePreferenceField({ initial }: { readonly initial: ThemePreference }) {
  const [preference, choose] = useThemePreference(initial);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="sr-only">Tema da interface</legend>
      {(["light", "dark", "system"] as const).map((value) => (
        <label
          key={value}
          className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-border bg-surface px-3 has-[:checked]:border-primary"
        >
          <input
            type="radio"
            name="theme-preference"
            value={value}
            checked={preference === value}
            onChange={() => choose(value)}
            className="size-4 accent-[var(--color-primary)]"
          />
          <span className="text-sm">{THEME_LABELS[value]}</span>
        </label>
      ))}
      <p className="text-xs text-muted">Vale só para este navegador.</p>
    </fieldset>
  );
}
