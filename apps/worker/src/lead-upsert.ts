import type { Prisma, TenantTx } from "@prospect-ai/db";
import type { BusinessCandidate } from "@prospect-ai/providers";

export type UpsertOutcome = "created" | "updated" | "merged" | "duplicateCandidate";

const FILLABLE = [
  "niche",
  "municipalityId",
  "website",
  "domain",
  "phone",
  "email",
  "street",
  "houseNumber",
  "district",
  "postcode",
  "latitude",
  "longitude",
  "cnpj",
] as const;
type Fillable = (typeof FILLABLE)[number];
type LeadFields = { [K in Fillable]: string | number | null };

/** Só preenche campos vazios: nunca sobrescreve dados já existentes (inclusive edições humanas). */
function missingFields(existing: LeadFields, candidate: BusinessCandidate): Prisma.LeadUncheckedUpdateInput {
  const patch: Record<string, string | number> = {};
  for (const field of FILLABLE) {
    const value = candidate[field];
    if (existing[field] === null && value !== null && value !== undefined) patch[field] = value;
  }
  return patch as Prisma.LeadUncheckedUpdateInput;
}

const LEAD_FIELDS_SELECT = Object.fromEntries([["id", true], ...FILLABLE.map((f) => [f, true])]) as Record<
  "id" | Fillable,
  true
>;

/**
 * Deduplicação (docs/DATA-SOURCES.md):
 * 1. mesma fonte + ID externo => atualiza (repetir a busca não duplica);
 * 2. mesmo CNPJ válido, mesmo domínio na mesma cidade, ou mesmo telefone => junta ao lead existente;
 * 3. mesmo nome normalizado na mesma cidade sem outro vínculo => cria o lead e registra candidata a duplicata.
 */
export async function upsertCandidate(
  tx: TenantTx,
  organizationId: string,
  jobId: string,
  candidate: BusinessCandidate,
): Promise<UpsertOutcome> {
  const sourceData = {
    license: candidate.license,
    attributes: candidate.attributes,
    jobId,
    observedAt: new Date(),
  };

  const existingSource = await tx.leadSource.findUnique({
    where: {
      organizationId_provider_externalId: {
        organizationId,
        provider: candidate.provider,
        externalId: candidate.externalId,
      },
    },
    select: { id: true, lead: { select: LEAD_FIELDS_SELECT } },
  });
  if (existingSource) {
    const patch = missingFields(existingSource.lead as LeadFields & { id: string }, candidate);
    if (Object.keys(patch).length > 0) {
      await tx.lead.update({ where: { id: existingSource.lead.id }, data: patch });
    }
    await tx.leadSource.update({ where: { id: existingSource.id }, data: sourceData });
    return "updated";
  }

  const strongMatch =
    (candidate.cnpj
      ? await tx.lead.findFirst({
          where: { organizationId, cnpj: candidate.cnpj },
          select: LEAD_FIELDS_SELECT,
          orderBy: { createdAt: "asc" },
        })
      : null) ??
    (candidate.domain
      ? await tx.lead.findFirst({
          where: { organizationId, domain: candidate.domain, municipalityId: candidate.municipalityId },
          select: LEAD_FIELDS_SELECT,
          orderBy: { createdAt: "asc" },
        })
      : null) ??
    (candidate.phone
      ? await tx.lead.findFirst({
          where: { organizationId, phone: candidate.phone },
          select: LEAD_FIELDS_SELECT,
          orderBy: { createdAt: "asc" },
        })
      : null);

  if (strongMatch) {
    const patch = missingFields(strongMatch as LeadFields & { id: string }, candidate);
    if (Object.keys(patch).length > 0) await tx.lead.update({ where: { id: strongMatch.id }, data: patch });
    await tx.leadSource.create({
      data: {
        organizationId,
        leadId: strongMatch.id,
        provider: candidate.provider,
        externalId: candidate.externalId,
        ...sourceData,
      },
    });
    return "merged";
  }

  const nameMatch =
    candidate.municipalityId === null
      ? null
      : await tx.lead.findFirst({
          where: { organizationId, nameNormalized: candidate.nameNormalized, municipalityId: candidate.municipalityId },
          select: { id: true },
          orderBy: { createdAt: "asc" },
        });

  const created = await tx.lead.create({
    data: {
      organizationId,
      name: candidate.name,
      nameNormalized: candidate.nameNormalized,
      niche: candidate.niche,
      municipalityId: candidate.municipalityId,
      website: candidate.website,
      domain: candidate.domain,
      phone: candidate.phone,
      email: candidate.email,
      street: candidate.street,
      houseNumber: candidate.houseNumber,
      district: candidate.district,
      postcode: candidate.postcode,
      latitude: candidate.latitude,
      longitude: candidate.longitude,
      cnpj: candidate.cnpj,
      sources: {
        // organizationId da fonte vem da relação composta com o lead.
        create: {
          provider: candidate.provider,
          externalId: candidate.externalId,
          ...sourceData,
        },
      },
    },
    select: { id: true },
  });

  if (nameMatch) {
    await tx.leadDuplicateCandidate.create({
      data: { organizationId, leadId: created.id, existingLeadId: nameMatch.id, reason: "NAME_AND_CITY" },
    });
    return "duplicateCandidate";
  }
  return "created";
}
