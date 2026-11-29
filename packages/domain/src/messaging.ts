/**
 * Supressão (ADR-009), templates de mensagem e follow-ups (SRS RF09/RF10).
 * O app nunca envia mensagens: só prepara o texto; o envio é manual e confirmado pela pessoa.
 */
import { createHmac } from "node:crypto";
import { normalizeBrazilianPhone, normalizeEmail } from "./normalize.js";
import type { PipelineStage } from "./pipeline.js";
import { SIGNAL_CODES, readSignal, type SignalCode } from "./signals.js";

// ---------------------------------------------------------------- supressão

export const SUPPRESSION_CHANNELS = ["EMAIL", "PHONE"] as const;
export type SuppressionChannel = (typeof SUPPRESSION_CHANNELS)[number];

export const SUPPRESSION_REASONS = ["OPT_OUT_REQUEST", "LEGAL_REQUEST", "WRONG_CONTACT", "OTHER"] as const;
export type SuppressionReason = (typeof SUPPRESSION_REASONS)[number];

export const SUPPRESSION_REASON_LABELS: Readonly<Record<SuppressionReason, string>> = {
  OPT_OUT_REQUEST: "Pediu para não ser contatado",
  LEGAL_REQUEST: "Solicitação de titular (LGPD)",
  WRONG_CONTACT: "Contato errado",
  OTHER: "Outro",
};

export const SUPPRESSION_KEY_MIN_LENGTH = 32;

/** Normaliza o contato do canal; null se inválido. */
export function normalizeContact(channel: SuppressionChannel, raw: string): string | null {
  return channel === "EMAIL" ? normalizeEmail(raw) : normalizeBrazilianPhone(raw);
}

/** HMAC-SHA256(chave, "<canal>:<contato normalizado>") em hex (ADR-009). */
export function suppressionHash(key: string, channel: SuppressionChannel, normalized: string): string {
  if (key.length < SUPPRESSION_KEY_MIN_LENGTH) throw new Error("Chave de supressão curta demais");
  return createHmac("sha256", key).update(`${channel}:${normalized}`).digest("hex");
}

/** Hashes dos contatos conhecidos de um lead (os que existem e são válidos). */
export function leadContactHashes(
  key: string,
  lead: { readonly email: string | null; readonly phone: string | null },
): { channel: SuppressionChannel; hash: string }[] {
  const out: { channel: SuppressionChannel; hash: string }[] = [];
  const email = lead.email ? normalizeEmail(lead.email) : null;
  const phone = lead.phone ? normalizeBrazilianPhone(lead.phone) : null;
  if (email) out.push({ channel: "EMAIL", hash: suppressionHash(key, "EMAIL", email) });
  if (phone) out.push({ channel: "PHONE", hash: suppressionHash(key, "PHONE", phone) });
  return out;
}

// ---------------------------------------------------------------- templates

export const MESSAGE_CHANNELS = ["EMAIL", "WHATSAPP"] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];

export const MESSAGE_CHANNEL_LABELS: Readonly<Record<MessageChannel, string>> = { EMAIL: "E-mail", WHATSAPP: "WhatsApp" };

export const TEMPLATE_FIELDS = ["empresa", "cidade", "nicho", "site", "pontos_de_atencao"] as const;
export type TemplateField = (typeof TEMPLATE_FIELDS)[number];

export const TEMPLATE_LIMITS = { name: 100, subject: 200, body: 4000 } as const;

export type TemplateValues = Readonly<Partial<Record<TemplateField, string>>>;

export type RenderResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly missing: readonly TemplateField[] };

const FIELD_RE = /\{\{\s*([a-z_]+)\s*\}\}/g;
const BLOCK_RE = /\[\[([\s\S]*?)\]\]/g;
/** Marca interna de trecho omitido (caractere de uso privado, não aparece em templates). */
const OMITTED = "";

/** Campos usados no texto que não existem no catálogo (erro de digitação no template). */
export function unknownFields(template: string): string[] {
  const unknown = new Set<string>();
  for (const m of template.matchAll(FIELD_RE)) {
    const name = m[1] ?? "";
    if (!(TEMPLATE_FIELDS as readonly string[]).includes(name)) unknown.add(name);
  }
  return [...unknown];
}

const filled = (values: TemplateValues, field: string): string | undefined => {
  const v = values[field as TemplateField];
  return v !== undefined && v.trim().length > 0 ? v : undefined;
};

/**
 * Renderiza o template. Trechos `[[ ... ]]` somem inteiros se algum campo deles faltar (RF09:
 * omitir campos ausentes); campo ausente fora de `[[ ]]` impede a renderização e é listado.
 */
export function renderTemplate(template: string, values: TemplateValues): RenderResult {
  const withBlocks = template.replace(BLOCK_RE, (_all, inner: string) => {
    const fields = [...inner.matchAll(FIELD_RE)].map((m) => m[1] ?? "");
    return fields.every((f) => filled(values, f) !== undefined) ? inner : OMITTED;
  });
  const missing = new Set<TemplateField>();
  const text = withBlocks.replace(FIELD_RE, (_all, name: string) => {
    const v = filled(values, name);
    if (v === undefined) missing.add(name as TemplateField);
    return v ?? "";
  });
  if (missing.size > 0) return { ok: false, missing: [...missing] };
  // Linha que só tinha um trecho omitido some inteira; o resto do texto fica como escrito.
  const cleaned = text
    .split("\n")
    .filter((line) => !(line.includes(OMITTED) && line.replaceAll(OMITTED, "").trim() === ""))
    .map((line) => line.replaceAll(OMITTED, ""))
    .join("\n");
  return { ok: true, text: cleaned.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() };
}

/** Link que só abre o app de e-mail/WhatsApp da pessoa (nada é enviado pelo sistema). */
export function composeLink(channel: MessageChannel, to: string, subject: string | null, body: string): string {
  if (channel === "EMAIL") {
    const params = new URLSearchParams();
    if (subject) params.set("subject", subject);
    params.set("body", body);
    return `mailto:${encodeURIComponent(to)}?${params.toString().replace(/\+/g, "%20")}`;
  }
  return `https://wa.me/${to.replace(/\D/g, "")}?text=${encodeURIComponent(body)}`;
}

// ---------------------------------------------------------------- follow-ups

export const FOLLOW_UP_DEFAULT_DAYS = 3;
export const FOLLOW_UP_STATUSES = ["PENDING", "DONE", "CANCELED"] as const;
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];

/** Etapas em que follow-ups pendentes perdem sentido (respondeu, fechou ou perdeu). */
const CLOSES_FOLLOW_UPS: ReadonlySet<PipelineStage> = new Set(["REPLIED", "INTERESTED", "PREVIEW_SENT", "NEGOTIATING", "WON", "LOST"]);

export function stageCancelsFollowUps(stage: PipelineStage): boolean {
  return CLOSES_FOLLOW_UPS.has(stage);
}

// ---------------------------------------------------------------- pontos de atenção

/** Frases para {{pontos_de_atencao}}: só problemas de evidências aprovadas e vigentes. */
export const ISSUE_PHRASES: Readonly<Record<SignalCode, string>> = {
  SITE_REACHABLE: "o site não respondeu quando verificamos",
  HTTPS_VALID: "o site não tem HTTPS válido",
  HTTP_TO_HTTPS_REDIRECT: "o endereço com http:// não leva para a versão segura (https://)",
  MOBILE_VIEWPORT: "o site não está configurado para celular",
  SEO_TITLE: "a página inicial não tem título",
  SEO_META_DESCRIPTION: "a página inicial não tem descrição para buscadores",
  SEO_CANONICAL: "a página inicial não indica o endereço principal (canonical)",
  SEO_NOINDEX: "a página inicial está marcada para não aparecer em buscadores",
  SEO_ROBOTS_BLOCKS_ALL: "o robots.txt bloqueia todos os buscadores",
};

/** Lista "- ..." dos problemas; string vazia (campo ausente) se não houver. */
export function attentionPoints(evidences: readonly { signalCode: SignalCode; observedValue: unknown }[]): string {
  const seen = new Set<SignalCode>();
  const lines: string[] = [];
  for (const code of SIGNAL_CODES) {
    const ev = evidences.find((e) => e.signalCode === code);
    if (!ev || seen.has(code)) continue;
    seen.add(code);
    if (readSignal(code, ev.observedValue, "HUMAN_VERIFIED") === "issue") lines.push(`- ${ISSUE_PHRASES[code]}`);
  }
  return lines.join("\n");
}
