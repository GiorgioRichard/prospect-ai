/**
 * Diagnóstico (SRS RF11/RF12; ADR-010): conteúdo só com evidências aprovadas e vigentes,
 * versões imutáveis e link público por token aleatório guardado como hash.
 */
import { createHash, randomBytes } from "node:crypto";
import { isValidEvidence } from "./review.js";
import { SIGNAL_LABELS, readSignal, type EvidenceStatus, type SignalCode, type SignalReading } from "./signals.js";

export const DIAGNOSTIC_TEMPLATE_VERSION = "diagnostic-v1";
export const SHARE_DEFAULT_DAYS = 30;
export const SHARE_MAX_DAYS = 90;
export const DIAGNOSTIC_MAX_EVIDENCES = 30;

/** Recomendação em linguagem simples para cada ponto de atenção (sem promessa de resultado). */
export const RECOMMENDATIONS: Readonly<Record<SignalCode, string>> = {
  SITE_REACHABLE: "Verificar a hospedagem e o domínio para que o site responda de forma estável.",
  HTTPS_VALID: "Instalar ou renovar o certificado HTTPS para que o navegador não mostre alertas de segurança.",
  HTTP_TO_HTTPS_REDIRECT: "Redirecionar o endereço com http:// para a versão segura (https://).",
  MOBILE_VIEWPORT: "Adaptar o site para celular (configuração de viewport e layout responsivo).",
  SEO_TITLE: "Definir um título claro na página inicial, com o nome e o serviço principal.",
  SEO_META_DESCRIPTION: "Escrever uma descrição para buscadores que resuma o que a empresa oferece.",
  SEO_CANONICAL: "Indicar o endereço principal da página (canonical) para evitar páginas duplicadas.",
  SEO_NOINDEX: "Revisar a marcação noindex, que impede a página de aparecer em buscadores.",
  SEO_ROBOTS_BLOCKS_ALL: "Ajustar o robots.txt, que hoje bloqueia todos os buscadores.",
};

const asRecord = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {});

/** Remove caracteres de controle e limita o tamanho de textos vindos de terceiros. */
export function plainText(value: unknown, max = 300): string {
  const s = typeof value === "string" ? value : String(value ?? "");
  // eslint-disable-next-line no-control-regex
  const clean = s.replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, " ").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** O que foi observado, em linguagem simples, para o relatório. */
export function describeObservation(code: SignalCode, value: unknown): string {
  const v = asRecord(value);
  switch (code) {
    case "SITE_REACHABLE":
      return v["reachable"] === false ? "O site não respondeu" : `O site respondeu (status ${plainText(v["status"] ?? "?", 10)})`;
    case "HTTPS_VALID":
      return v["valid"] === true ? "Certificado HTTPS válido" : "Sem certificado HTTPS válido";
    case "HTTP_TO_HTTPS_REDIRECT":
      return v["redirects"] === true ? "O endereço http:// redireciona para https://" : "O endereço http:// não redireciona para https://";
    case "MOBILE_VIEWPORT":
      return v["present"] === true ? "Configurado para celular (viewport)" : "Sem configuração para celular (viewport)";
    case "SEO_TITLE":
      return v["present"] === true ? `Título: “${plainText(v["value"], 120)}”` : "Página inicial sem título";
    case "SEO_META_DESCRIPTION":
      return v["present"] === true ? "Possui descrição para buscadores" : "Sem descrição para buscadores";
    case "SEO_CANONICAL":
      return v["present"] === true ? "Indica o endereço principal (canonical)" : "Não indica o endereço principal (canonical)";
    case "SEO_NOINDEX":
      return v["noindex"] === true ? "Marcada para não aparecer em buscadores (noindex)" : "Tecnicamente indexável";
    case "SEO_ROBOTS_BLOCKS_ALL":
      if (v["robotsFound"] === false) return "Sem robots.txt (não bloqueia buscadores)";
      return v["blocked"] === true ? "robots.txt bloqueia todos os buscadores" : "robots.txt não bloqueia o site todo";
  }
}

export interface DiagnosticEvidenceInput {
  readonly id: string;
  readonly leadId: string;
  readonly signalCode: SignalCode;
  readonly observedValue: unknown;
  readonly status: EvidenceStatus;
  readonly sourceUrl: string | null;
  readonly methodologyVersion: string;
  readonly observedAt: Date;
  readonly expiresAt: Date | null;
  readonly verifiedAt: Date | null;
}

export type SelectionCheck = { readonly ok: true } | { readonly ok: false; readonly invalidIds: readonly string[]; readonly reason: string };

/** Só evidências do lead, aprovadas por pessoa, vigentes e com no máximo uma por sinal (RF11). */
export function checkSelection(
  leadId: string,
  requestedIds: readonly string[],
  found: readonly DiagnosticEvidenceInput[],
  now: Date,
): SelectionCheck {
  if (requestedIds.length === 0) return { ok: false, invalidIds: [], reason: "Selecione ao menos uma evidência" };
  const byId = new Map(found.map((e) => [e.id, e]));
  const invalid = requestedIds.filter((id) => {
    const e = byId.get(id);
    return !e || e.leadId !== leadId || !isValidEvidence(e.status, e.expiresAt, now);
  });
  if (invalid.length > 0) {
    return { ok: false, invalidIds: invalid, reason: "Só evidências aprovadas e dentro da validade deste lead podem entrar no diagnóstico" };
  }
  const signals = requestedIds.map((id) => byId.get(id)?.signalCode);
  if (new Set(signals).size !== signals.length) return { ok: false, invalidIds: [], reason: "Selecione no máximo uma evidência por sinal" };
  return { ok: true };
}

export interface DiagnosticFinding {
  readonly evidenceId: string;
  readonly signalCode: SignalCode;
  readonly label: string;
  readonly reading: SignalReading;
  readonly observed: string;
  readonly recommendation: string | null;
  readonly sourceUrl: string | null;
  readonly observedAt: string;
  readonly verifiedAt: string | null;
  readonly methodologyVersion: string;
}

export interface DiagnosticContent {
  readonly templateVersion: string;
  readonly workspaceName: string;
  readonly leadName: string;
  readonly city: string | null;
  readonly website: string | null;
  readonly generatedAt: string;
  readonly version: number;
  readonly issues: number;
  readonly findings: readonly DiagnosticFinding[];
}

/** Snapshot do conteúdo: pontos de atenção primeiro, depois o que está ok; ordem estável por sinal. */
export function buildDiagnosticContent(input: {
  workspaceName: string;
  leadName: string;
  city: string | null;
  website: string | null;
  version: number;
  generatedAt: Date;
  evidences: readonly DiagnosticEvidenceInput[];
}): DiagnosticContent {
  const findings = input.evidences
    .map((e): DiagnosticFinding => {
      const reading = readSignal(e.signalCode, e.observedValue, "HUMAN_VERIFIED");
      return {
        evidenceId: e.id,
        signalCode: e.signalCode,
        label: SIGNAL_LABELS[e.signalCode],
        reading,
        observed: describeObservation(e.signalCode, e.observedValue),
        recommendation: reading === "issue" ? RECOMMENDATIONS[e.signalCode] : null,
        sourceUrl: e.sourceUrl ? plainText(e.sourceUrl, 200) : null,
        observedAt: e.observedAt.toISOString(),
        verifiedAt: e.verifiedAt?.toISOString() ?? null,
        methodologyVersion: e.methodologyVersion,
      };
    })
    .sort((a, b) => {
      const rank = (r: SignalReading) => (r === "issue" ? 0 : r === "unknown" ? 2 : 1);
      return rank(a.reading) - rank(b.reading) || (a.signalCode < b.signalCode ? -1 : 1);
    });
  return {
    templateVersion: DIAGNOSTIC_TEMPLATE_VERSION,
    workspaceName: plainText(input.workspaceName, 120),
    leadName: plainText(input.leadName, 200),
    city: input.city ? plainText(input.city, 120) : null,
    website: input.website ? plainText(input.website, 200) : null,
    generatedAt: input.generatedAt.toISOString(),
    version: input.version,
    issues: findings.filter((f) => f.reading === "issue").length,
    findings,
  };
}

/** Token de compartilhamento: 32 bytes aleatórios; o banco guarda só o hash. */
export function createShareToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashShareToken(token) };
}

export function hashShareToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Formato do token (43 caracteres base64url) — checagem barata antes de ir ao banco. */
export function isShareTokenFormat(token: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}
