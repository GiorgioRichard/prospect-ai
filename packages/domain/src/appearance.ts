/**
 * Aparência por workspace (E16, ADR-012): cores escolhidas pelo usuário e as regras de
 * contraste WCAG 2.2 AA que elas precisam cumprir nos dois temas e no e-mail HTML.
 * Funções puras: a web usa para avisar ao vivo e a API para recusar (422).
 */

/** Cor `#RRGGBB` (minúsculas ou maiúsculas). Nada de nomes, rgb() ou CSS livre. */
export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export const APPEARANCE_FIELDS = [
  "lightBackground",
  "lightPrimary",
  "darkBackground",
  "darkPrimary",
  "emailHeader",
  "emailAccent",
] as const;
export type AppearanceField = (typeof APPEARANCE_FIELDS)[number];
export type AppearanceColors = Readonly<Record<AppearanceField, string>>;

export const APPEARANCE_FIELD_LABELS: Readonly<Record<AppearanceField, string>> = {
  lightBackground: "Fundo (tema claro)",
  lightPrimary: "Botões e destaque (tema claro)",
  darkBackground: "Fundo (tema escuro)",
  darkPrimary: "Botões e destaque (tema escuro)",
  emailHeader: "Cabeçalho do e-mail",
  emailAccent: "Botões e links do e-mail",
};

/** Padrão do design system (docs/DESIGN-SYSTEM.md): laranja ajustado para AA sobre branco e quase-preto. */
export const DEFAULT_APPEARANCE: AppearanceColors = {
  lightBackground: "#f6f6f4",
  lightPrimary: "#c2410c",
  darkBackground: "#0e0f12",
  darkPrimary: "#fb923c",
  emailHeader: "#16181d",
  emailAccent: "#c2410c",
};

/** Cores fixas do tema com que as escolhidas precisam contrastar. */
export const THEME_FIXED = {
  light: { surface: "#ffffff", text: "#15171c", muted: "#4a505c" },
  dark: { surface: "#17191f", text: "#eef0f4", muted: "#a8afbd" },
  email: { body: "#ffffff" },
} as const;

export const WHITE = "#ffffff";
export const NEAR_BLACK = "#111318";

/** Texto normal (AA 1.4.3). */
export const MIN_TEXT_CONTRAST = 4.5;

export function isHexColor(value: string): boolean {
  return HEX_COLOR_PATTERN.test(value);
}

export function normalizeHex(value: string): string {
  if (!isHexColor(value)) throw new Error(`cor inválida: ${value}`);
  return value.toLowerCase();
}

function channel(hex: string, offset: number): number {
  return parseInt(hex.slice(offset, offset + 2), 16);
}

function linear(c8: number): number {
  const c = c8 / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Luminância relativa (WCAG 2.x). */
export function relativeLuminance(hex: string): number {
  const h = normalizeHex(hex);
  return (
    0.2126 * linear(channel(h, 1)) + 0.7152 * linear(channel(h, 3)) + 0.0722 * linear(channel(h, 5))
  );
}

/** Razão de contraste entre duas cores, de 1 a 21. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** Texto (branco ou quase-preto) com mais contraste sobre a cor de fundo dada. */
export function readableTextOn(background: string): string {
  return contrastRatio(WHITE, background) >= contrastRatio(NEAR_BLACK, background)
    ? WHITE
    : NEAR_BLACK;
}

/** Mistura `from` em direção a `to` (0 = from, 1 = to), em sRGB. */
export function mixHex(from: string, to: string, amount: number): string {
  const a = normalizeHex(from);
  const b = normalizeHex(to);
  const t = Math.min(1, Math.max(0, amount));
  const parts = [1, 3, 5].map((o) => {
    const v = Math.round(channel(a, o) + (channel(b, o) - channel(a, o)) * t);
    return v.toString(16).padStart(2, "0");
  });
  return `#${parts.join("")}`;
}

/**
 * Cor de hover de um botão: afasta a cor do texto do botão, então o contraste só aumenta.
 */
export function hoverColor(primary: string): string {
  return mixHex(primary, readableTextOn(primary) === WHITE ? "#000000" : WHITE, 0.15);
}

export interface ContrastCheck {
  readonly field: AppearanceField;
  /** Descrição do par para a mensagem de erro, em pt-BR. */
  readonly pair: string;
  readonly ratio: number;
  readonly minimum: number;
  readonly ok: boolean;
}

function check(
  field: AppearanceField,
  pair: string,
  a: string,
  b: string,
  minimum = MIN_TEXT_CONTRAST,
): ContrastCheck {
  const ratio = contrastRatio(a, b);
  return { field, pair, ratio, minimum, ok: ratio >= minimum };
}

/**
 * Todos os pares de contraste que uma combinação de cores precisa cumprir.
 * A primária também é cor de link (texto), por isso exige 4,5:1 sobre fundo e superfície.
 */
export function checkAppearanceContrast(colors: AppearanceColors): ContrastCheck[] {
  const { light, dark, email } = THEME_FIXED;
  return [
    check("lightBackground", "texto sobre o fundo claro", light.text, colors.lightBackground),
    check(
      "lightBackground",
      "texto secundário sobre o fundo claro",
      light.muted,
      colors.lightBackground,
    ),
    check(
      "lightPrimary",
      "texto do botão sobre a cor do botão (claro)",
      readableTextOn(colors.lightPrimary),
      colors.lightPrimary,
    ),
    check("lightPrimary", "links sobre os cartões (claro)", colors.lightPrimary, light.surface),
    check("lightPrimary", "links sobre o fundo claro", colors.lightPrimary, colors.lightBackground),
    check("darkBackground", "texto sobre o fundo escuro", dark.text, colors.darkBackground),
    check(
      "darkBackground",
      "texto secundário sobre o fundo escuro",
      dark.muted,
      colors.darkBackground,
    ),
    check(
      "darkPrimary",
      "texto do botão sobre a cor do botão (escuro)",
      readableTextOn(colors.darkPrimary),
      colors.darkPrimary,
    ),
    check("darkPrimary", "links sobre os cartões (escuro)", colors.darkPrimary, dark.surface),
    check("darkPrimary", "links sobre o fundo escuro", colors.darkPrimary, colors.darkBackground),
    check(
      "emailHeader",
      "texto sobre o cabeçalho do e-mail",
      readableTextOn(colors.emailHeader),
      colors.emailHeader,
    ),
    check(
      "emailAccent",
      "texto do botão do e-mail",
      readableTextOn(colors.emailAccent),
      colors.emailAccent,
    ),
    check("emailAccent", "links do e-mail sobre o fundo branco", colors.emailAccent, email.body),
  ];
}

export function failedContrast(colors: AppearanceColors): ContrastCheck[] {
  return checkAppearanceContrast(colors).filter((c) => !c.ok);
}

/** "4,49:1" — formato pt-BR, truncado (nunca arredonda 4,499 para 4,50). */
export function formatRatio(ratio: number): string {
  return `${(Math.floor(ratio * 100) / 100).toFixed(2).replace(".", ",")}:1`;
}

/**
 * Variáveis CSS do workspace. Só aceita cores já validadas em `#RRGGBB`: o resultado vai
 * para um `<style nonce>` e não pode carregar CSS arbitrário (ADR-012).
 */
export function appearanceCssVariables(colors: AppearanceColors): { light: string; dark: string } {
  const c = Object.fromEntries(
    APPEARANCE_FIELDS.map((f) => [f, normalizeHex(colors[f])]),
  ) as Record<AppearanceField, string>;
  const block = (bg: string, primary: string) =>
    [
      `--color-bg:${bg}`,
      `--color-primary:${primary}`,
      `--color-primary-hover:${hoverColor(primary)}`,
      `--color-primary-text:${readableTextOn(primary)}`,
      `--color-focus:${primary}`,
    ].join(";");
  return {
    light: block(c.lightBackground, c.lightPrimary),
    dark: block(c.darkBackground, c.darkPrimary),
  };
}

/** Bloco CSS completo com os seletores de tema (ver globals.css). */
export function appearanceStylesheet(colors: AppearanceColors): string {
  const v = appearanceCssVariables(colors);
  return [
    `:root{${v.light}}`,
    `:root[data-theme="dark"]{${v.dark}}`,
    `@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){${v.dark}}}`,
  ].join("\n");
}

// ---------------------------------------------------------------------------------------------
// Prévias de mensagem (só formatação; o envio continua manual, SECURITY.md)
// ---------------------------------------------------------------------------------------------

export type WhatsAppSegment =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "bold" | "italic" | "strike" | "mono"; readonly text: string }
  | { readonly kind: "break" };

const WHATSAPP_MARKS: ReadonlyArray<{ mark: string; kind: "bold" | "italic" | "strike" | "mono" }> =
  [
    { mark: "```", kind: "mono" },
    { mark: "*", kind: "bold" },
    { mark: "_", kind: "italic" },
    { mark: "~", kind: "strike" },
  ];

/**
 * Converte a formatação do WhatsApp (`*negrito*`, `_itálico_`, `~riscado~`, ```mono```) em
 * segmentos para a prévia. Não gera HTML: a web renderiza como elementos React (texto escapado).
 */
export function parseWhatsAppFormatting(body: string): WhatsAppSegment[] {
  const out: WhatsAppSegment[] = [];
  const lines = body.split(/\r?\n/);
  lines.forEach((line, index) => {
    if (index > 0) out.push({ kind: "break" });
    let rest = line;
    let plain = "";
    while (rest.length > 0) {
      const found = WHATSAPP_MARKS.find(({ mark }) => {
        if (!rest.startsWith(mark)) return false;
        const end = rest.indexOf(mark, mark.length);
        // Precisa de conteúdo, sem espaço logo após a abertura nem antes do fechamento.
        return end > mark.length && rest[mark.length] !== " " && rest[end - 1] !== " ";
      });
      if (found) {
        const end = rest.indexOf(found.mark, found.mark.length);
        if (plain) out.push({ kind: "text", text: plain });
        plain = "";
        out.push({ kind: found.kind, text: rest.slice(found.mark.length, end) });
        rest = rest.slice(end + found.mark.length);
      } else {
        plain += rest[0];
        rest = rest.slice(1);
      }
    }
    if (plain) out.push({ kind: "text", text: plain });
  });
  return out;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface EmailPreviewInput {
  readonly colors: AppearanceColors;
  readonly workspaceName: string;
  readonly subject: string;
  readonly body: string;
}

/**
 * Documento HTML de prévia do e-mail (tabelas e estilos inline, como clientes de e-mail exigem).
 * Todo texto é escapado; as cores passam por `normalizeHex`. Usado num `iframe sandbox srcdoc`.
 */
export function renderEmailPreviewHtml(input: EmailPreviewInput): string {
  const header = normalizeHex(input.colors.emailHeader);
  const accent = normalizeHex(input.colors.emailAccent);
  const headerText = readableTextOn(header);
  const accentText = readableTextOn(accent);
  const paragraphs = input.body
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin:0 0 16px;line-height:1.6">${escapeHtml(p).replace(/\r?\n/g, "<br>")}</p>`,
    )
    .join("");
  return [
    '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">',
    `<title>${escapeHtml(input.subject)}</title></head>`,
    '<body style="margin:0;padding:24px 12px;background:#eef0f3;font-family:Arial,Helvetica,sans-serif;color:#15171c">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden">',
    `<tr><td style="background:${header};color:${headerText};padding:20px 24px;font-size:18px;font-weight:bold">${escapeHtml(input.workspaceName)}</td></tr>`,
    `<tr><td style="padding:24px;font-size:15px">${paragraphs}`,
    `<p style="margin:24px 0 0"><span style="display:inline-block;background:${accent};color:${accentText};padding:12px 20px;border-radius:8px;font-weight:bold">Responder</span></p>`,
    `<p style="margin:24px 0 0;font-size:13px;color:#4a505c">Prefere não receber? <a href="#" style="color:${accent}">Cancelar recebimento</a></p>`,
    "</td></tr></table></body></html>",
  ].join("");
}
