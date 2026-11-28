import { NICHES, type NicheCode } from "@prospect-ai/domain";
import { ProviderError } from "../errors.js";
import { overpassResponseSchema, toBusinessCandidate, type BusinessCandidate } from "./mapping.js";
import { buildOverpassQuery } from "./query.js";

export interface OverpassClientOptions {
  readonly endpoint: string;
  /** Identificação exigida pela política de uso do Overpass. */
  readonly userAgent: string;
  readonly timeoutMs?: number;
  readonly cacheTtlMs?: number;
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => number;
}

export interface BusinessSearch {
  readonly municipalityId: number;
  readonly niche: NicheCode;
  readonly limit: number;
}

export interface BusinessProvider {
  search(input: BusinessSearch): Promise<BusinessCandidate[]>;
}

const MAX_CACHE_ENTRIES = 500;

/**
 * Cliente Overpass com: uma consulta por vez por processo, cache em memória (24h por padrão)
 * por município+nicho+limite, timeout e classificação de erros transitórios.
 */
export function createOverpassClient(options: OverpassClientOptions): BusinessProvider {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 120_000;
  const cacheTtlMs = options.cacheTtlMs ?? 24 * 60 * 60 * 1000;
  const now = options.now ?? Date.now;
  const cache = new Map<string, { at: number; value: BusinessCandidate[] }>();
  let queue: Promise<unknown> = Promise.resolve();

  async function fetchOnce(input: BusinessSearch): Promise<BusinessCandidate[]> {
    const query = buildOverpassQuery({
      ibgeCode: input.municipalityId,
      tags: NICHES[input.niche].osmTags,
      limit: input.limit,
      timeoutSeconds: Math.floor(timeoutMs / 1000) - 5,
    });

    let res: Response;
    try {
      res = await fetchImpl(options.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
          "User-Agent": options.userAgent,
        },
        body: new URLSearchParams({ data: query }).toString(),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const reason = err instanceof Error && err.name === "TimeoutError" ? "tempo esgotado" : "falha de rede";
      throw new ProviderError(`Overpass indisponível (${reason})`, true);
    }

    if (res.status === 429 || res.status === 504 || res.status >= 500) {
      throw new ProviderError(`Overpass respondeu ${res.status}`, true);
    }
    if (!res.ok) throw new ProviderError(`Overpass recusou a consulta (${res.status})`, false);

    const parsed = overpassResponseSchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) throw new ProviderError("Resposta inválida do Overpass", true);
    // O Overpass devolve 200 com "remark" quando a consulta estoura tempo ou memória no servidor.
    if (parsed.data.remark && /error|timed out|out of memory/i.test(parsed.data.remark)) {
      throw new ProviderError("Overpass interrompeu a consulta (tempo ou memória)", true);
    }

    const seen = new Set<string>();
    const candidates: BusinessCandidate[] = [];
    for (const element of parsed.data.elements) {
      const candidate = toBusinessCandidate(element, input.niche, input.municipalityId);
      if (candidate && !seen.has(candidate.externalId)) {
        seen.add(candidate.externalId);
        candidates.push(candidate);
      }
    }
    return candidates;
  }

  return {
    search(input) {
      const key = `${input.municipalityId}:${input.niche}:${input.limit}`;
      const cached = cache.get(key);
      if (cached && now() - cached.at < cacheTtlMs) return Promise.resolve(cached.value);

      // Serializa as consultas: no máximo uma por vez ao servidor público.
      const run = queue.then(() => fetchOnce(input));
      queue = run.catch(() => undefined);
      return run.then((value) => {
        if (cache.size >= MAX_CACHE_ENTRIES) {
          const oldest = cache.keys().next().value;
          if (oldest !== undefined) cache.delete(oldest);
        }
        cache.set(key, { at: now(), value });
        return value;
      });
    },
  };
}
