/**
 * Backup das buscas comerciais (E17; ADR-014): checksum do conteúdo e planejamento da restauração.
 * Funções puras: a API usa para a prévia e o worker para gravar, com as mesmas regras.
 */
import { createHash } from "node:crypto";

export const BACKUP_FORMAT = "prospect-ai.backup" as const;
export const BACKUP_SCHEMA_VERSION = 1 as const;

/** Limites do arquivo (docs/API.md). Exportar um workspace acima deles é recusado. */
export const BACKUP_LIMITS = {
  maxBytes: 10 * 1024 * 1024,
  maxProfiles: 100,
  maxJobs: 2_000,
  maxLeads: 5_000,
  maxEvents: 50_000,
  maxSourcesPerLead: 20,
  maxEventsPerLead: 500,
} as const;

/**
 * Modo de conflito escolhido na restauração. Nada é sobrescrito sem escolha explícita:
 * KEEP ignora o que já existe; FILL só preenche vazios e acrescenta histórico; REPLACE troca pelo do arquivo.
 */
export const BACKUP_CONFLICT_MODES = ["KEEP", "FILL", "REPLACE"] as const;
export type BackupConflictMode = (typeof BACKUP_CONFLICT_MODES)[number];

export const BACKUP_CONFLICT_MODE_LABELS: Readonly<Record<BackupConflictMode, string>> = {
  KEEP: "Manter o que já existe",
  FILL: "Completar campos vazios",
  REPLACE: "Substituir pelo backup",
};

/** JSON com chaves ordenadas (recursivo), sem espaços: base estável para o checksum. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item === undefined ? null : item)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

/** SHA-256 do bloco `data` em JSON canônico. Detecta corrupção e edição manual; não é assinatura. */
export function backupChecksum(data: unknown): string {
  return createHash("sha256").update(canonicalJson(data)).digest("hex");
}

// ---------------------------------------------------------------- deduplicação de leads

/** Campos usados na deduplicação (mesmas regras da busca e da importação CSV, docs/DATA-SOURCES.md). */
export interface DedupLead {
  readonly cnpj: string | null;
  readonly domain: string | null;
  readonly phone: string | null;
  readonly municipalityId: number | null;
  readonly nameNormalized: string;
  readonly sources: readonly { readonly provider: string; readonly externalId: string }[];
}

export type LeadMatch =
  | { readonly kind: "NEW" }
  | { readonly kind: "DUPLICATE"; readonly leadId: string; readonly reason: "SOURCE" | "CNPJ" | "DOMAIN" | "PHONE" }
  /** Mesmo nome e cidade, sem outro vínculo: cria o lead e registra candidata a duplicata. */
  | { readonly kind: "POSSIBLE_DUPLICATE"; readonly leadId: string };

/** Índice em memória dos leads de um workspace (o primeiro registrado em cada chave vence, como o mais antigo no banco). */
export class LeadDedupIndex {
  private readonly bySource = new Map<string, string>();
  private readonly byCnpj = new Map<string, string>();
  private readonly byDomainCity = new Map<string, string>();
  private readonly byPhone = new Map<string, string>();
  private readonly byNameCity = new Map<string, string>();

  add(lead: DedupLead, id: string): void {
    const put = (map: Map<string, string>, key: string | null) => {
      if (key !== null && !map.has(key)) map.set(key, id);
    };
    for (const s of lead.sources) put(this.bySource, `${s.provider}|${s.externalId}`);
    put(this.byCnpj, lead.cnpj);
    put(this.byDomainCity, lead.domain ? `${lead.domain}|${lead.municipalityId ?? ""}` : null);
    put(this.byPhone, lead.phone);
    put(this.byNameCity, lead.municipalityId === null ? null : `${lead.nameNormalized}|${lead.municipalityId}`);
  }

  /** Ordem: fonte + ID externo; CNPJ; domínio na mesma cidade; telefone; nome + cidade. */
  match(lead: DedupLead): LeadMatch {
    for (const s of lead.sources) {
      const id = this.bySource.get(`${s.provider}|${s.externalId}`);
      if (id) return { kind: "DUPLICATE", leadId: id, reason: "SOURCE" };
    }
    const strong: [Map<string, string>, string | null, "CNPJ" | "DOMAIN" | "PHONE"][] = [
      [this.byCnpj, lead.cnpj, "CNPJ"],
      [this.byDomainCity, lead.domain ? `${lead.domain}|${lead.municipalityId ?? ""}` : null, "DOMAIN"],
      [this.byPhone, lead.phone, "PHONE"],
    ];
    for (const [map, key, reason] of strong) {
      const id = key === null ? undefined : map.get(key);
      if (id) return { kind: "DUPLICATE", leadId: id, reason };
    }
    const byName = lead.municipalityId === null ? undefined : this.byNameCity.get(`${lead.nameNormalized}|${lead.municipalityId}`);
    return byName ? { kind: "POSSIBLE_DUPLICATE", leadId: byName } : { kind: "NEW" };
  }
}

/**
 * Decide o destino de cada lead do arquivo. Leads do próprio arquivo entram no índice ao serem
 * planejados (com o ID do arquivo), então repetições dentro do arquivo também são deduplicadas.
 */
export function planLeadRestore<T extends DedupLead & { readonly id: string }>(
  index: LeadDedupIndex,
  leads: readonly T[],
): { lead: T; match: LeadMatch }[] {
  return leads.map((lead) => {
    const match = index.match(lead);
    if (match.kind !== "DUPLICATE") index.add(lead, lead.id);
    return { lead, match };
  });
}

// ---------------------------------------------------------------- perfis e campos

/** União sem repetição, preservando a ordem (atuais primeiro). */
export function unionValues<T>(current: readonly T[], incoming: readonly T[]): T[] {
  return [...new Set([...current, ...incoming])];
}

/**
 * Campos a gravar num lead existente. FILL: só os vazios; REPLACE: todos que o arquivo tem (valores
 * vazios do arquivo nunca apagam dados); KEEP: nada.
 */
export function leadFieldPatch<K extends string>(
  mode: BackupConflictMode,
  current: Readonly<Record<K, string | number | null>>,
  incoming: Readonly<Record<K, string | number | null>>,
  fields: readonly K[],
): Partial<Record<K, string | number>> {
  if (mode === "KEEP") return {};
  const patch: Partial<Record<K, string | number>> = {};
  for (const field of fields) {
    const value = incoming[field];
    if (value === null) continue;
    if (mode === "FILL" ? current[field] === null : current[field] !== value) patch[field] = value;
  }
  return patch;
}
