import { createHash } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import {
  idempotencyKeySchema,
  importDeclarationSchema,
  type ImportInputRow,
  type ImportJobPayload,
} from "@prospect-ai/contracts";
import { isUniqueViolation, withUserContext, type Prisma, type PrismaClient, type TenantTx } from "@prospect-ai/db";
import { canImportData, normalizeSearchText } from "@prospect-ai/domain";
import {
  CSV_LIMITS,
  CsvFileError,
  buildRejectedReport,
  parseCsvImport,
  type CsvRejectedRow,
} from "@prospect-ai/providers";
import { getUserId } from "./auth.js";
import { HttpError } from "./http-error.js";
import { toJob } from "./jobs.js";
import { readMultipart } from "./multipart.js";
import { requireActorRole } from "./tenant.js";
import { parseInput } from "./validation.js";

const workspaceParamsSchema = z.object({ workspaceId: z.uuid() });
const jobParamsSchema = z.object({ workspaceId: z.uuid(), jobId: z.uuid() });
const reportSchema = z.object({ rejected: z.array(z.custom<CsvRejectedRow>()) });
const JOB_TYPE = "CSV_IMPORT";

/** Mapa "nome normalizado|UF" -> código IBGE (referência pública, carregada uma vez por processo). */
let municipalityIndex: Map<string, number> | null = null;
async function loadMunicipalityIndex(tx: TenantTx): Promise<Map<string, number>> {
  if (municipalityIndex) return municipalityIndex;
  const all = await tx.municipality.findMany({ select: { id: true, nameNormalized: true, uf: true } });
  municipalityIndex = new Map(all.map((m) => [`${m.nameNormalized}|${m.uf.trim()}`, m.id]));
  return municipalityIndex;
}

export function createImportsRouter(prisma: PrismaClient): Router {
  const router = Router({ mergeParams: true });

  router.post("/imports", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const idempotency = idempotencyKeySchema.safeParse(req.header("Idempotency-Key"));
    if (!idempotency.success) throw new HttpError("INVALID_INPUT", "Cabeçalho Idempotency-Key obrigatório");

    // Autoriza antes de ler o arquivo.
    await withUserContext(prisma, userId, async (tx) => {
      const role = await requireActorRole(tx, workspaceId, userId);
      if (!canImportData(role)) throw new HttpError("FORBIDDEN", "Apenas proprietários e administradores importam dados");
    });

    const form = await readMultipart(req, CSV_LIMITS.maxBytes);
    const declaration = parseInput(importDeclarationSchema, form.fields);
    if (!form.file) throw new HttpError("INVALID_INPUT", "Envie um arquivo CSV");

    let parsed;
    try {
      parsed = parseCsvImport(form.file.bytes);
    } catch (err) {
      if (err instanceof CsvFileError) throw new HttpError("INVALID_INPUT", err.message);
      throw err;
    }

    const fileHash = createHash("sha256").update(form.file.bytes).digest("hex");
    const payloadHash = createHash("sha256").update(`${fileHash}|${declaration.origin}`).digest("hex");
    const key = { organizationId: workspaceId, type: JOB_TYPE, idempotencyKey: idempotency.data };
    const findExisting = (tx: TenantTx) => tx.job.findUnique({ where: { organizationId_type_idempotencyKey: key } });

    const outcome = await withUserContext(prisma, userId, async (tx) => {
      const existing = await findExisting(tx);
      if (existing) return { job: existing, created: false };

      // Resolve cidade/UF contra a lista do IBGE; não encontradas viram linhas rejeitadas.
      const index = await loadMunicipalityIndex(tx);
      const rejected: CsvRejectedRow[] = [...parsed.rejected];
      const input: ImportInputRow[] = [];
      for (const row of parsed.rows) {
        let municipalityId: number | null = null;
        if (row.city && row.uf) {
          municipalityId = index.get(`${normalizeSearchText(row.city)}|${row.uf}`) ?? null;
          if (municipalityId === null) {
            rejected.push({
              line: row.line,
              reasons: ["cidade: não encontrada no IBGE para a UF informada"],
              values: { nome: row.name, cidade: row.city, uf: row.uf },
            });
            continue;
          }
        }
        const { city: _city, uf: _uf, ...rest } = row;
        input.push({ ...rest, municipalityId });
      }
      rejected.sort((a, b) => a.line - b.line);

      const payload: ImportJobPayload = {
        fileName: form.file?.name ?? "arquivo.csv",
        fileHash,
        origin: declaration.origin,
        encoding: parsed.encoding,
        delimiter: parsed.delimiter,
        totalRows: parsed.totalRows,
        validRows: input.length,
        rejectedRows: rejected.length,
        ignoredColumns: parsed.ignoredColumns,
        declaredBy: userId,
        declaredAt: new Date().toISOString(),
      };
      const job = await tx.job.create({
        data: { ...key, payloadHash, payload, input, report: { rejected } as unknown as Prisma.InputJsonObject, createdBy: userId },
      });
      return { job, created: true };
    }).catch(async (err: unknown) => {
      if (!isUniqueViolation(err)) throw err;
      const raced = await withUserContext(prisma, userId, findExisting);
      if (raced) return { job: raced, created: false };
      throw new HttpError("CONFLICT", "Já existe uma busca ou importação em andamento neste workspace. Aguarde ou cancele-a.");
    });

    if (!outcome.created && outcome.job.payloadHash !== payloadHash) {
      throw new HttpError("CONFLICT", "Idempotency-Key já usada com outro arquivo");
    }
    res.status(202).json(toJob(outcome.job));
  });

  /** Relatório das linhas rejeitadas, em CSV seguro para abrir no Excel. */
  router.get("/jobs/:jobId/rejected", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, jobId } = parseInput(jobParamsSchema, req.params);
    const job = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      return tx.job.findFirst({
        where: { id: jobId, organizationId: workspaceId, type: JOB_TYPE },
        select: { report: true },
      });
    });
    if (!job) throw new HttpError("NOT_FOUND", "Importação não encontrada");
    const report = reportSchema.safeParse(job.report);
    res
      .status(200)
      .type("text/csv; charset=utf-8")
      .setHeader("Content-Disposition", `attachment; filename="linhas-rejeitadas-${jobId.slice(0, 8)}.csv"`)
      .send(buildRejectedReport(report.success ? report.data.rejected : []));
  });

  return router;
}
