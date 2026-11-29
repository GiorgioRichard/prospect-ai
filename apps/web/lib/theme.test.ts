import { describe, expect, it } from "vitest";
import { parseThemePreference, themeAttribute, themeCookieString } from "./theme";

describe("preferência de tema", () => {
  it("aceita só light/dark; o resto é system", () => {
    expect(parseThemePreference("dark")).toBe("dark");
    expect(parseThemePreference("light")).toBe("light");
    for (const v of [undefined, null, "", "DARK", "blue", "dark;x"])
      expect(parseThemePreference(v)).toBe("system");
  });

  it("system não marca o <html>", () => {
    expect(themeAttribute("system")).toBeUndefined();
    expect(themeAttribute("dark")).toBe("dark");
  });

  it("cookie: um ano, SameSite=Lax; system apaga", () => {
    expect(themeCookieString("dark", true)).toBe(
      "pa-theme=dark; Path=/; SameSite=Lax; Max-Age=31536000; Secure",
    );
    expect(themeCookieString("system", false)).toBe("pa-theme=; Path=/; SameSite=Lax; Max-Age=0");
  });
});
