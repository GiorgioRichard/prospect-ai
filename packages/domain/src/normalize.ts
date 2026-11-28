/**
 * Normalização de dados de empresas para deduplicação (docs/DATA-SOURCES.md).
 * Funções puras: entradas inválidas retornam null (nunca inventam valores).
 */

export interface NormalizedWebsite {
  readonly website: string;
  /** Host sem "www.", em minúsculas. */
  readonly domain: string;
}

export function normalizeWebsite(raw: string | undefined | null): NormalizedWebsite | null {
  if (!raw) return null;
  const trimmed = raw.trim().split(/[;\s]/)[0] ?? "";
  if (trimmed.length === 0 || trimmed.length > 2048) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host.includes(".") || url.username || url.password) return null;
  return { website: url.toString(), domain: host.replace(/^www\./, "") };
}

/**
 * Telefone brasileiro em E.164 (+55DDNNNNNNNN[N]). Aceita formatos comuns de cadastro.
 * Se houver vários separados por ";" ou ",", usa o primeiro válido.
 */
export function normalizeBrazilianPhone(raw: string | undefined | null): string | null {
  if (!raw) return null;
  for (const part of raw.split(/[;,/]/)) {
    let digits = part.replace(/\D/g, "");
    if (digits.startsWith("00")) digits = digits.slice(2);
    if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) digits = digits.slice(2);
    if (digits.startsWith("0") && (digits.length === 11 || digits.length === 12)) digits = digits.slice(1);
    if (digits.length !== 10 && digits.length !== 11) continue;
    const ddd = Number(digits.slice(0, 2));
    if (ddd < 11 || ddd > 99) continue;
    if (digits.length === 11 && digits[2] !== "9") continue;
    return `+55${digits}`;
  }
  return null;
}

export function normalizeEmail(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const email = raw.trim().split(/[;,\s]/)[0]?.toLowerCase() ?? "";
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 254 ? email : null;
}

/** Nome para comparação: sem acento, minúsculas, sem pontuação nem sufixos societários. */
export function normalizeCompanyName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\b(ltda|me|epp|eireli|s ?a|cia)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** CNPJ com dígitos verificadores válidos, só números; null se inválido. */
export function normalizeCnpj(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) return null;
  const calc = (base: string, weights: number[]) => {
    const sum = weights.reduce((acc, w, i) => acc + Number(base[i]) * w, 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  const d1 = calc(digits.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = calc(digits.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return d1 === Number(digits[12]) && d2 === Number(digits[13]) ? digits : null;
}
