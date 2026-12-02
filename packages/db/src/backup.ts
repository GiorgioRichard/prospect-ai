import type { TenantTx } from "./index.js";

/** Prefixo da Idempotency-Key dos jobs restaurados de backup (E17): repetir a restauração não duplica o histórico. */
export const RESTORED_JOB_KEY_PREFIX = "restore-";

export interface RestoreStateLead {
  readonly id: string;
  readonly name: string;
  readonly cnpj: string | null;
  readonly domain: string | null;
  readonly phone: string | null;
  readonly municipalityId: number | null;
  readonly nameNormalized: string;
  readonly sources: readonly { readonly provider: string; readonly externalId: string }[];
}

export interface RestoreState {
  /** Do mais antigo para o mais novo (o mais antigo vence na deduplicação, como na importação). */
  readonly leads: readonly RestoreStateLead[];
  readonly profiles: readonly {
    readonly id: string;
    readonly name: string;
    readonly services: readonly string[];
    readonly niches: readonly string[];
    readonly municipalityIds: readonly number[];
  }[];
  /** IDs originais dos jobs já restaurados neste workspace. */
  readonly restoredJobIds: ReadonlySet<string>;
}

/** Estado atual do workspace usado pela prévia e pela restauração (sujeito a RLS). */
export async function loadRestoreState(tx: TenantTx, organizationId: string): Promise<RestoreState> {
  const [leads, profiles, jobs] = await Promise.all([
    tx.lead.findMany({
      where: { organizationId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        name: true,
        cnpj: true,
        domain: true,
        phone: true,
        municipalityId: true,
        nameNormalized: true,
        sources: { select: { provider: true, externalId: true } },
      },
    }),
    tx.commercialProfile.findMany({
      where: { organizationId },
      select: { id: true, name: true, services: true, niches: true, regions: { select: { municipalityId: true } } },
    }),
    tx.job.findMany({
      where: { organizationId, idempotencyKey: { startsWith: RESTORED_JOB_KEY_PREFIX } },
      select: { idempotencyKey: true },
    }),
  ]);
  return {
    leads,
    profiles: profiles.map(({ regions, ...p }) => ({ ...p, municipalityIds: regions.map((r) => r.municipalityId) })),
    restoredJobIds: new Set(jobs.map((j) => j.idempotencyKey.slice(RESTORED_JOB_KEY_PREFIX.length))),
  };
}

/** Códigos IBGE do conjunto que não existem na tabela de municípios. */
export async function unknownMunicipalityIds(tx: TenantTx, ids: Iterable<number>): Promise<number[]> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return [];
  const found = await tx.municipality.findMany({ where: { id: { in: wanted } }, select: { id: true } });
  const known = new Set(found.map((m) => m.id));
  return wanted.filter((id) => !known.has(id));
}
