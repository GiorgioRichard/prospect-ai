/** Preferência de tema (E16, ADR-012): cookie por navegador; sem cookie, segue o sistema. */
export const THEME_COOKIE = "pa-theme";
export const THEME_PREFERENCES = ["light", "dark", "system"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = Exclude<ThemePreference, "system">;

export const THEME_LABELS: Readonly<Record<ThemePreference, string>> = {
  light: "Claro",
  dark: "Escuro",
  system: "Seguir o sistema",
};

/** Um ano; o valor não é segredo (só "light" ou "dark"). */
export const THEME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function parseThemePreference(value: string | undefined | null): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

/** Valor do atributo data-theme no <html>: ausente em "system" (o CSS usa prefers-color-scheme). */
export function themeAttribute(preference: ThemePreference): ResolvedTheme | undefined {
  return preference === "system" ? undefined : preference;
}

/** Cookie gravado no navegador; `system` apaga o cookie. */
export function themeCookieString(preference: ThemePreference, secure: boolean): string {
  const base = `${THEME_COOKIE}=${preference === "system" ? "" : preference}; Path=/; SameSite=Lax`;
  const age = preference === "system" ? "; Max-Age=0" : `; Max-Age=${THEME_COOKIE_MAX_AGE}`;
  return `${base}${age}${secure ? "; Secure" : ""}`;
}
