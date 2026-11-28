import { normalizeWebsite, type SignalCode } from "@prospect-ai/domain";
import { SafeFetchError, type SafeFetchResult } from "../net/safe-fetch.js";
import { extractHeadSignals, robotsBlocksAll } from "./html.js";

export interface EvidenceDraft {
  readonly signalCode: SignalCode;
  readonly sourceUrl: string | null;
  readonly observedValue: Record<string, unknown>;
  readonly status: "DETECTED" | "INCONCLUSIVE";
}

export type Fetcher = (url: string) => Promise<SafeFetchResult>;

type Outcome = { ok: true; result: SafeFetchResult } | { ok: false; error: SafeFetchError };

async function attempt(fetcher: Fetcher, url: string): Promise<Outcome> {
  try {
    return { ok: true, result: await fetcher(url) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof SafeFetchError ? err : new SafeFetchError("network", "Falha inesperada"),
    };
  }
}

const errorInfo = (e: SafeFetchError) => ({ error: e.kind, ...(e.code ? { code: e.code } : {}) });

/** Conexão recusada na porta 443 enquanto a 80 responde é observação definitiva de "sem HTTPS". */
const isDefinitiveHttpsFailure = (e: SafeFetchError) =>
  e.kind === "tls" || (e.kind === "network" && e.code === "ECONNREFUSED");

/**
 * Audita a página inicial e o robots.txt de um site (método audit-http-v1).
 * Falhas de rede, DNS ou bloqueio viram evidência INCONCLUSIVE: nunca afirmam ausência.
 */
export async function auditSite(website: string, fetcher: Fetcher): Promise<EvidenceDraft[]> {
  const normalized = normalizeWebsite(website);
  if (!normalized) {
    return [
      {
        signalCode: "SITE_REACHABLE",
        sourceUrl: null,
        observedValue: { reachable: null, error: "invalid_url" },
        status: "INCONCLUSIVE",
      },
    ];
  }

  const httpsUrl = new URL(normalized.website);
  httpsUrl.protocol = "https:";
  const httpUrl = new URL(normalized.website);
  httpUrl.protocol = "http:";

  const httpsOutcome = await attempt(fetcher, httpsUrl.toString());
  const httpOutcome = await attempt(fetcher, httpUrl.toString());
  const drafts: EvidenceDraft[] = [];

  // HTTPS
  if (httpsOutcome.ok) {
    drafts.push({
      signalCode: "HTTPS_VALID",
      sourceUrl: httpsUrl.toString(),
      observedValue: { valid: true, finalUrl: httpsOutcome.result.finalUrl },
      status: "DETECTED",
    });
  } else if (isDefinitiveHttpsFailure(httpsOutcome.error) && httpOutcome.ok) {
    drafts.push({
      signalCode: "HTTPS_VALID",
      sourceUrl: httpsUrl.toString(),
      observedValue: { valid: false, ...errorInfo(httpsOutcome.error) },
      status: "DETECTED",
    });
  } else {
    drafts.push({
      signalCode: "HTTPS_VALID",
      sourceUrl: httpsUrl.toString(),
      observedValue: { valid: null, ...errorInfo(httpsOutcome.error) },
      status: "INCONCLUSIVE",
    });
  }

  // HTTP -> HTTPS
  if (httpOutcome.ok) {
    drafts.push({
      signalCode: "HTTP_TO_HTTPS_REDIRECT",
      sourceUrl: httpUrl.toString(),
      observedValue: {
        redirects: httpOutcome.result.finalUrl.startsWith("https:"),
        finalUrl: httpOutcome.result.finalUrl,
      },
      status: "DETECTED",
    });
  } else {
    drafts.push({
      signalCode: "HTTP_TO_HTTPS_REDIRECT",
      sourceUrl: httpUrl.toString(),
      observedValue: { redirects: null, ...errorInfo(httpOutcome.error) },
      status: "INCONCLUSIVE",
    });
  }

  const page = httpsOutcome.ok ? httpsOutcome.result : httpOutcome.ok ? httpOutcome.result : null;
  if (!page) {
    const error = httpsOutcome.ok ? null : httpsOutcome.error;
    drafts.push({
      signalCode: "SITE_REACHABLE",
      sourceUrl: normalized.website,
      observedValue: { reachable: null, ...(error ? errorInfo(error) : {}) },
      status: "INCONCLUSIVE",
    });
    return drafts;
  }

  drafts.push({
    signalCode: "SITE_REACHABLE",
    sourceUrl: page.finalUrl,
    observedValue: { reachable: page.status < 500, status: page.status },
    status: page.status < 500 ? "DETECTED" : "INCONCLUSIVE",
  });

  // Sinais da página: só com HTML real e resposta bem-sucedida.
  const pageSignals: SignalCode[] = ["MOBILE_VIEWPORT", "SEO_TITLE", "SEO_META_DESCRIPTION", "SEO_CANONICAL", "SEO_NOINDEX"];
  if (page.body === null || page.status >= 400) {
    for (const code of pageSignals) {
      drafts.push({
        signalCode: code,
        sourceUrl: page.finalUrl,
        observedValue: { present: null, reason: page.body === null ? "not_html" : `status_${page.status}` },
        status: "INCONCLUSIVE",
      });
    }
  } else {
    const head = extractHeadSignals(page.body);
    const headerRobots = String(page.headers["x-robots-tag"] ?? "").toLowerCase();
    const metaNoindex = (head.robots ?? "").toLowerCase().includes("noindex");
    const headerNoindex = headerRobots.includes("noindex");
    const viewportOk = (head.viewport ?? "").toLowerCase().replace(/\s+/g, "").includes("width=device-width");
    const at = page.finalUrl;
    drafts.push(
      { signalCode: "MOBILE_VIEWPORT", sourceUrl: at, observedValue: { present: viewportOk, content: head.viewport }, status: "DETECTED" },
      {
        signalCode: "SEO_TITLE",
        sourceUrl: at,
        observedValue: { present: Boolean(head.title), length: head.title?.length ?? 0, value: head.title },
        status: "DETECTED",
      },
      {
        signalCode: "SEO_META_DESCRIPTION",
        sourceUrl: at,
        observedValue: { present: Boolean(head.description), length: head.description?.length ?? 0 },
        status: "DETECTED",
      },
      { signalCode: "SEO_CANONICAL", sourceUrl: at, observedValue: { present: Boolean(head.canonical), href: head.canonical }, status: "DETECTED" },
      {
        signalCode: "SEO_NOINDEX",
        sourceUrl: at,
        observedValue: { noindex: metaNoindex || headerNoindex, source: metaNoindex ? "meta" : headerNoindex ? "header" : null },
        status: "DETECTED",
      },
    );
  }

  // robots.txt na origem final.
  const robotsUrl = new URL("/robots.txt", page.finalUrl).toString();
  const robots = await attempt(fetcher, robotsUrl);
  if (robots.ok && robots.result.status === 200 && robots.result.body !== null) {
    drafts.push({
      signalCode: "SEO_ROBOTS_BLOCKS_ALL",
      sourceUrl: robotsUrl,
      observedValue: { blocked: robotsBlocksAll(robots.result.body), robotsFound: true },
      status: "DETECTED",
    });
  } else if (robots.ok && robots.result.status === 404) {
    drafts.push({ signalCode: "SEO_ROBOTS_BLOCKS_ALL", sourceUrl: robotsUrl, observedValue: { blocked: false, robotsFound: false }, status: "DETECTED" });
  } else {
    drafts.push({
      signalCode: "SEO_ROBOTS_BLOCKS_ALL",
      sourceUrl: robotsUrl,
      observedValue: { blocked: null, ...(robots.ok ? { status: robots.result.status } : errorInfo(robots.error)) },
      status: "INCONCLUSIVE",
    });
  }
  return drafts;
}
