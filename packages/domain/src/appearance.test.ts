import { describe, expect, it } from "vitest";
import {
  DEFAULT_APPEARANCE,
  NEAR_BLACK,
  WHITE,
  appearanceStylesheet,
  checkAppearanceContrast,
  contrastRatio,
  failedContrast,
  formatRatio,
  hoverColor,
  isHexColor,
  parseWhatsAppFormatting,
  readableTextOn,
  renderEmailPreviewHtml,
} from "./appearance.js";

describe("contraste WCAG", () => {
  it("razões conhecidas", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#ffffff")).toBe(1);
    // #767676 sobre branco é o cinza clássico no limite do AA (4,54:1).
    expect(contrastRatio("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
    expect(contrastRatio("#777777", "#ffffff")).toBeLessThan(4.5);
  });

  it("é simétrica e aceita maiúsculas", () => {
    expect(contrastRatio("#C2410C", "#fff000".toUpperCase())).toBe(
      contrastRatio("#fff000", "#c2410c"),
    );
  });

  it("formatRatio trunca em vez de arredondar para cima", () => {
    expect(formatRatio(4.499)).toBe("4,49:1");
    expect(formatRatio(21)).toBe("21,00:1");
  });

  it("texto do botão escolhe branco ou quase-preto", () => {
    expect(readableTextOn("#c2410c")).toBe(WHITE);
    expect(readableTextOn("#fb923c")).toBe(NEAR_BLACK);
    expect(readableTextOn("#ffff00")).toBe(NEAR_BLACK);
  });

  it("hover nunca reduz o contraste com o texto do botão", () => {
    for (const color of ["#c2410c", "#fb923c", "#1d4ed8", "#22c55e", "#777777"]) {
      const text = readableTextOn(color);
      expect(contrastRatio(text, hoverColor(color))).toBeGreaterThanOrEqual(
        contrastRatio(text, color),
      );
    }
  });

  it("as cores padrão cumprem todos os pares", () => {
    expect(failedContrast(DEFAULT_APPEARANCE)).toEqual([]);
    expect(checkAppearanceContrast(DEFAULT_APPEARANCE).length).toBe(13);
  });

  it("aponta o campo e o par que falham", () => {
    const failed = failedContrast({
      ...DEFAULT_APPEARANCE,
      lightPrimary: "#fdba74",
      darkBackground: "#9ca3af",
    });
    // O fundo escuro claro demais também derruba os links (primária) sobre ele.
    expect(new Set(failed.map((f) => f.field))).toEqual(
      new Set(["lightPrimary", "darkBackground", "darkPrimary"]),
    );
    expect(failed.every((f) => f.ratio < f.minimum)).toBe(true);
  });
});

describe("validação de cor", () => {
  it("só #RRGGBB", () => {
    expect(isHexColor("#a1B2c3")).toBe(true);
    for (const bad of [
      "red",
      "#fff",
      "#12345g",
      "#1234567",
      "rgb(0,0,0)",
      "#000000;}body{x:y",
      "",
    ]) {
      expect(isHexColor(bad)).toBe(false);
    }
  });

  it("folha de estilo recusa valor fora de hex (sem injeção de CSS)", () => {
    expect(() =>
      appearanceStylesheet({ ...DEFAULT_APPEARANCE, lightPrimary: "#000;}*{x:y" }),
    ).toThrow();
  });

  it("folha de estilo traz os dois temas", () => {
    const css = appearanceStylesheet(DEFAULT_APPEARANCE);
    expect(css).toContain(":root{--color-bg:#f6f6f4;--color-primary:#c2410c");
    expect(css).toContain(':root[data-theme="dark"]{--color-bg:#0e0f12');
    expect(css).toContain('@media (prefers-color-scheme: dark){:root:not([data-theme="light"])');
    expect(css).not.toMatch(/[<>]/);
  });
});

describe("prévia do WhatsApp", () => {
  it("negrito, itálico, riscado, mono e quebras", () => {
    expect(parseWhatsAppFormatting("Olá *Clínica*, _tudo_ ~bem~?\n```x```")).toEqual([
      { kind: "text", text: "Olá " },
      { kind: "bold", text: "Clínica" },
      { kind: "text", text: ", " },
      { kind: "italic", text: "tudo" },
      { kind: "text", text: " " },
      { kind: "strike", text: "bem" },
      { kind: "text", text: "?" },
      { kind: "break" },
      { kind: "mono", text: "x" },
    ]);
  });

  it("marcador sem par ou com espaço fica como texto", () => {
    expect(parseWhatsAppFormatting("5 * 3 = 15 e a_b")).toEqual([
      { kind: "text", text: "5 * 3 = 15 e a_b" },
    ]);
  });
});

describe("prévia do e-mail HTML", () => {
  it("escapa texto e usa as cores", () => {
    const html = renderEmailPreviewHtml({
      colors: DEFAULT_APPEARANCE,
      workspaceName: "<b>Agência</b>",
      subject: "Oi",
      body: "Linha <script>alert(1)</script>\n\nSegundo parágrafo",
    });
    expect(html).toContain("&lt;b&gt;Agência&lt;/b&gt;");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain("background:#16181d");
    expect(html.match(/<p style="margin:0 0 16px/g)?.length).toBe(2);
  });
});
