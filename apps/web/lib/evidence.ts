import type { Evidence } from "@prospect-ai/contracts";
import { readSignal, type SignalReading } from "@prospect-ai/domain";

const ERROR_TEXT: Record<string, string> = {
  tls: "certificado inválido",
  dns: "domínio não encontrado",
  timeout: "não respondeu a tempo",
  network: "falha de conexão",
  blocked: "endereço não público (bloqueado por segurança)",
  too_many_redirects: "redirecionamentos demais",
  invalid_url: "endereço inválido",
};

const asRecord = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {});

/** Texto curto, em linguagem simples, do que foi observado (sem interpretar intenção de compra). */
export function describeEvidence(evidence: Pick<Evidence, "signalCode" | "observedValue" | "status">): string {
  const v = asRecord(evidence.observedValue);
  const error = typeof v["error"] === "string" ? (ERROR_TEXT[v["error"]] ?? String(v["error"])) : null;
  if (evidence.status === "INCONCLUSIVE") return error ? `Não foi possível verificar: ${error}` : "Não foi possível verificar";

  switch (evidence.signalCode) {
    case "SITE_REACHABLE":
      return `Respondeu com status ${String(v["status"] ?? "?")}`;
    case "HTTPS_VALID":
      return v["valid"] === true ? "Certificado válido" : `Sem HTTPS válido${error ? ` (${error})` : ""}`;
    case "HTTP_TO_HTTPS_REDIRECT":
      return v["redirects"] === true ? "Redireciona para HTTPS" : "Continua em HTTP";
    case "MOBILE_VIEWPORT":
      return v["present"] === true ? "Tem viewport para celular" : "Sem viewport para celular";
    case "SEO_TITLE":
      return v["present"] === true ? `“${String(v["value"] ?? "")}” (${String(v["length"] ?? 0)} caracteres)` : "Sem título";
    case "SEO_META_DESCRIPTION":
      return v["present"] === true ? `Presente (${String(v["length"] ?? 0)} caracteres)` : "Ausente";
    case "SEO_CANONICAL":
      return v["present"] === true ? "Presente" : "Ausente";
    case "SEO_NOINDEX":
      return v["noindex"] === true ? `Marcada como noindex (${String(v["source"] ?? "")})` : "Tecnicamente indexável";
    case "SEO_ROBOTS_BLOCKS_ALL":
      if (v["robotsFound"] === false) return "Sem robots.txt";
      return v["blocked"] === true ? "Bloqueia todos os robôs" : "Não bloqueia o site todo";
  }
}

export const READING_LABELS: Readonly<Record<SignalReading, string>> = {
  ok: "Sem problema",
  issue: "Ponto de atenção",
  unknown: "Inconclusivo",
};

export function readingOf(evidence: Pick<Evidence, "signalCode" | "observedValue" | "status">): SignalReading {
  return readSignal(evidence.signalCode, evidence.observedValue, evidence.status);
}
