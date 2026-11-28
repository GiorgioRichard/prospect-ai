/**
 * Sinais da auditoria de sites (docs/EVIDENCE.md). Versionado: mudar critérios gera nova versão.
 * Os valores observados descrevem o que foi visto; a interpretação comercial fica no score (E07).
 */
export const AUDIT_METHODOLOGY_VERSION = "audit-http-v1";

/** Validade inicial proposta para sinais estruturais (EVIDENCE.md: 30 dias; revisar no piloto). */
export const STRUCTURAL_SIGNAL_TTL_DAYS = 30;

export const SIGNAL_CODES = [
  "SITE_REACHABLE",
  "HTTPS_VALID",
  "HTTP_TO_HTTPS_REDIRECT",
  "MOBILE_VIEWPORT",
  "SEO_TITLE",
  "SEO_META_DESCRIPTION",
  "SEO_CANONICAL",
  "SEO_NOINDEX",
  "SEO_ROBOTS_BLOCKS_ALL",
] as const;
export type SignalCode = (typeof SIGNAL_CODES)[number];

export const EVIDENCE_STATUSES = [
  "DETECTED",
  "PENDING_REVIEW",
  "AUTO_VERIFIED",
  "HUMAN_VERIFIED",
  "REJECTED",
  "EXPIRED",
  "RESOLVED",
  "INCONCLUSIVE",
] as const;
export type EvidenceStatus = (typeof EVIDENCE_STATUSES)[number];

export const SIGNAL_LABELS: Readonly<Record<SignalCode, string>> = {
  SITE_REACHABLE: "Site acessível",
  HTTPS_VALID: "HTTPS com certificado válido",
  HTTP_TO_HTTPS_REDIRECT: "HTTP redireciona para HTTPS",
  MOBILE_VIEWPORT: "Preparado para celular (viewport)",
  SEO_TITLE: "Título da página",
  SEO_META_DESCRIPTION: "Meta description",
  SEO_CANONICAL: "URL canônica",
  SEO_NOINDEX: "Página marcada como noindex",
  SEO_ROBOTS_BLOCKS_ALL: "robots.txt bloqueia o site todo",
};

export type SignalReading = "ok" | "issue" | "unknown";

const bool = (value: unknown, key: string): boolean | null => {
  if (typeof value !== "object" || value === null) return null;
  const v = (value as Record<string, unknown>)[key];
  return typeof v === "boolean" ? v : null;
};

/**
 * Leitura do valor observado para a interface: "issue" quando o sinal indica um problema técnico,
 * "ok" quando não, "unknown" quando não há base (nunca tratar ausência de dado como ausência confirmada).
 */
export function readSignal(code: SignalCode, value: unknown, status: EvidenceStatus): SignalReading {
  if (status === "INCONCLUSIVE") return "unknown";
  const check = (key: string, issueWhen: boolean): SignalReading => {
    const v = bool(value, key);
    return v === null ? "unknown" : v === issueWhen ? "issue" : "ok";
  };
  switch (code) {
    case "SITE_REACHABLE":
      return check("reachable", false);
    case "HTTPS_VALID":
      return check("valid", false);
    case "HTTP_TO_HTTPS_REDIRECT":
      return check("redirects", false);
    case "MOBILE_VIEWPORT":
    case "SEO_TITLE":
    case "SEO_META_DESCRIPTION":
    case "SEO_CANONICAL":
      return check("present", false);
    case "SEO_NOINDEX":
      return check("noindex", true);
    case "SEO_ROBOTS_BLOCKS_ALL":
      return check("blocked", true);
  }
}
