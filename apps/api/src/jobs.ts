import { createHash } from "node:crypto";
import type { Request } from "express";
import { Router } from "express";
import { z } from "zod";
import {
  auditJobPayloadSchema,
  auditJobResultSchema,
  backupRestorePayloadSchema,
  backupRestoreResultSchema,
  createSearchJobBodySchema,
  diagnosticJobPayloadSchema,
  diagnosticJobResultSchema,
  idempotencyKeySchema,
  importJobPayloadSchema,
  jobErrorSchema,
  jobResultSchema,
  radarJobPayloadSchema,
  radarJobResultSchema,
  type CreateSearchJobBody,
  type Job,
  type Page,
} from "@prospect-ai/contracts";
import { isUniqueViolation, withUserContext, type PrismaClient, type TenantTx } from "@prospect-ai/db";
import { canWrite } from "@prospect-ai/domain";
import { getUserId } from "./auth.js";
import { HttpError } from "./http-error.js";
import { decodeCursor, toPage } from "./pagination.js";
import { requireActorRole } from "./tenant.js";
import { parseInput } from "./validation.js";

const workspaceParamsSchema = z.object({ workspaceId: z.uuid() });
const jobParamsSchema = z.object({ workspaceId: z.uuid(), jobId: z.uuid() });
const jobListQuerySchema = z.object({
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const JOB_TYPE = "OSM_SEARCH";

interface JobRow {
  id: string;
  type: string;
  status: string;
  payload: unknown;
  progress: unknown;
  result: unknown;
  errors: unknown;
  attempts: number;
  cancelRequested: boolean;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
}

export function toJob(row: JobRow): Job {
  const progress = z.object({ total: z.number(), processed: z.number() }).safeParse(row.progress);
  const errors = z.array(jobErrorSchema).safeParse(row.errors);
  const leadResult = () => {
    const r = jobResultSchema.safeParse(row.result);
    return r.success ? r.data : null;
  };
  // O "input" (linhas do CSV, conteúdo do backup) e o "report" nunca são devolvidos aqui.
  const typed =
    row.type === "CSV_IMPORT"
      ? { type: "CSV_IMPORT" as const, payload: importJobPayloadSchema.parse(row.payload), result: leadResult() }
      : row.type === "AUDIT"
        ? {
            type: "AUDIT" as const,
            payload: auditJobPayloadSchema.parse(row.payload),
            result: (() => {
              const r = auditJobResultSchema.safeParse(row.result);
              return r.success ? r.data : null;
            })(),
          }
        : row.type === "DIAGNOSTIC"
          ? {
              type: "DIAGNOSTIC" as const,
              payload: diagnosticJobPayloadSchema.parse(row.payload),
              result: (() => {
                const r = diagnosticJobResultSchema.safeParse(row.result);
                return r.success ? r.data : null;
              })(),
            }
          : row.type === "BACKUP_RESTORE"
          ? {
              type: "BACKUP_RESTORE" as const,
              payload: backupRestorePayloadSchema.parse(row.payload),
              result: (() => {
                const r = backupRestoreResultSchema.safeParse(row.result);
                return r.success ? r.data : null;
              })(),
            }
          : row.type === "RADAR"
          ? {
              type: "RADAR" as const,
              payload: radarJobPayloadSchema.parse(row.payload),
              result: (() => {
                const r = radarJobResultSchema.safeParse(row.result);
                return r.success ? r.data : null;
              })(),
            }
          : { type: "OSM_SEARCH" as const, payload: createSearchJobBodySchema.parse(row.payload), result: leadResult() };
  return {
    id: row.id,
    ...typed,
    status: row.status as Job["status"],
    progress: progress.success ? progress.data : { total: 0, processed: 0 },
    errors: errors.success ? errors.data : [],
    attempts: row.attempts,
    cancelRequested: row.cancelRequested,
    createdAt: row.createdAt.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null,
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}

/** Hash do conteúdo semântico (listas ordenadas): mesma busca com outra ordem é o mesmo payload. */
function payloadHash(body: CreateSearchJobBody): string {
  const canonical = {
    municipalityIds: [...body.municipalityIds].sort((a, b) => a - b),
    niches: [...body.niches].sort(),
    limit: body.limit,
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

/**
 * Cria um job com idempotência (mesma chave + mesmo hash devolve o existente; outro hash, 409)
 * e respeitando 1 job ativo por workspace (índice único parcial).
 */
export async function createJobIdempotent(
  prisma: PrismaClient,
  userId: string,
  key: { organizationId: string; type: string; idempotencyKey: string },
  hash: string,
  build: (tx: TenantTx) => Promise<{ payload: object; input?: object }>,
) {
  const findExisting = (tx: TenantTx) => tx.job.findUnique({ where: { organizationId_type_idempotencyKey: key } });
  const outcome = await withUserContext(prisma, userId, async (tx) => {
    const existing = await findExisting(tx);
    if (existing) return { job: existing, created: false };
    const data = await build(tx);
    const job = await tx.job.create({ data: { ...key, payloadHash: hash, ...data, createdBy: userId } });
    return { job, created: true };
  }).catch(async (err: unknown) => {
    if (!isUniqueViolation(err)) throw err;
    const raced = await withUserContext(prisma, userId, findExisting);
    if (raced) return { job: raced, created: false };
    throw new HttpError("CONFLICT", "Já existe uma busca, importação, auditoria ou radar em andamento neste workspace. Aguarde ou cancele-a.");
  });
  if (!outcome.created && outcome.job.payloadHash !== hash) {
    throw new HttpError("CONFLICT", "Idempotency-Key já usada com outros parâmetros");
  }
  return outcome.job;
}

export function readIdempotencyKey(req: Request): string {
  const parsed = idempotencyKeySchema.safeParse(req.header("Idempotency-Key"));
  if (!parsed.success) {
    throw new HttpError("INVALID_INPUT", "Cabeçalho Idempotency-Key obrigatório (8 a 100 caracteres: letras, números, - ou _)");
  }
  return parsed.data;
}

async function requireWriter(tx: TenantTx, workspaceId: string, userId: string): Promise<void> {
  const role = await requireActorRole(tx, workspaceId, userId);
  if (!canWrite(role)) throw new HttpError("FORBIDDEN", "Leitores não podem iniciar nem cancelar buscas");
}

export function createJobsRouter(prisma: PrismaClient): Router {
  const router = Router({ mergeParams: true });

  router.post("/search-jobs", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const idempotencyKey = readIdempotencyKey(req);
    const body = parseInput(createSearchJobBodySchema, req.body);
    const hash = payloadHash(body);
    const key = { organizationId: workspaceId, type: JOB_TYPE, idempotencyKey };

    const findExisting = (tx: TenantTx) =>
      tx.job.findUnique({ where: { organizationId_type_idempotencyKey: key } });

    const outcome = await withUserContext(prisma, userId, async (tx) => {
      await requireWriter(tx, workspaceId, userId);
      const existing = await findExisting(tx);
      if (existing) return { job: existing, created: false };

      const found = await tx.municipality.count({ where: { id: { in: body.municipalityIds } } });
      if (found !== body.municipalityIds.length) {
        throw new HttpError("INVALID_INPUT", "Há cidades inválidas na seleção", [{ path: "municipalityIds" }]);
      }
      const job = await tx.job.create({
        data: { ...key, payloadHash: hash, payload: body, createdBy: userId },
      });
      return { job, created: true };
    }).catch(async (err: unknown) => {
      if (!isUniqueViolation(err)) throw err;
      // Corrida com a mesma chave, ou já existe um job ativo neste workspace (índice único parcial).
      const raced = await withUserContext(prisma, userId, findExisting);
      if (raced) return { job: raced, created: false };
      throw new HttpError("CONFLICT", "Já existe uma busca em andamento neste workspace. Aguarde ou cancele-a.");
    });

    if (!outcome.created && outcome.job.payloadHash !== hash) {
      throw new HttpError("CONFLICT", "Idempotency-Key já usada com outros parâmetros");
    }
    res.status(202).json(toJob(outcome.job));
  });

  router.get("/jobs", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const query = parseInput(jobListQuerySchema, req.query);
    const after = decodeCursor(query.cursor);

    const rows = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      return tx.job.findMany({
        where: { organizationId: workspaceId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: query.limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      });
    });
    const page = toPage(rows, query.limit, (row) => row.id);
    const body: Page<Job> = { items: page.items.map(toJob), nextCursor: page.nextCursor };
    res.json(body);
  });

  router.get("/jobs/:jobId", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, jobId } = parseInput(jobParamsSchema, req.params);

    const row = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      return tx.job.findFirst({ where: { id: jobId, organizationId: workspaceId } });
    });
    if (!row) throw new HttpError("NOT_FOUND", "Job não encontrado");
    res.json(toJob(row));
  });

  router.post("/jobs/:jobId/cancel", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, jobId } = parseInput(jobParamsSchema, req.params);

    const row = await withUserContext(prisma, userId, async (tx) => {
      await requireWriter(tx, workspaceId, userId);
      const job = await tx.job.findFirst({ where: { id: jobId, organizationId: workspaceId } });
      if (!job) throw new HttpError("NOT_FOUND", "Job não encontrado");
      if (job.status === "QUEUED") {
        return tx.job.update({
          where: { id: job.id },
          data: { status: "CANCELED", cancelRequested: true, finishedAt: new Date() },
        });
      }
      if (job.status === "RUNNING") {
        // O worker interrompe ao verificar o pedido entre uma parte e outra da busca.
        return tx.job.update({ where: { id: job.id }, data: { cancelRequested: true } });
      }
      throw new HttpError("CONFLICT", "O job já terminou");
    });
    res.status(202).json(toJob(row));
  });

  return router;
}
