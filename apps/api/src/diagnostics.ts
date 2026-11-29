import { createHash, randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import {
  createDiagnosticBodySchema,
  createShareBodySchema,
  type CreateShareResult,
  type DiagnosticListItem,
  type DiagnosticVersion,
  type LeadDiagnostic,
  type Share,
} from "@prospect-ai/contracts";
import { isUniqueViolation, withUserContext, type PrismaClient, type TenantTx } from "@prospect-ai/db";
import {
  SHARE_DEFAULT_DAYS,
  SHARE_MAX_DAYS,
  canWrite,
  checkSelection,
  createShareToken,
  hashShareToken,
  isShareTokenFormat,
  type EvidenceStatus,
  type SignalCode,
} from "@prospect-ai/domain";
import { getUserId } from "./auth.js";
import { HttpError } from "./http-error.js";
import { readIdempotencyKey } from "./jobs.js";
import { suppressedChannels } from "./suppression.js";
import { requireActorRole } from "./tenant.js";
import { parseInput } from "./validation.js";

const workspaceParamsSchema = z.object({ workspaceId: z.uuid() });
const leadParamsSchema = z.object({ workspaceId: z.uuid(), leadId: z.uuid() });
const diagnosticParamsSchema = z.object({ workspaceId: z.uuid(), diagnosticId: z.uuid() });
const versionParamsSchema = z.object({ workspaceId: z.uuid(), versionId: z.uuid() });
const shareParamsSchema = z.object({ workspaceId: z.uuid(), shareId: z.uuid() });
const DAY_MS = 86_400_000;

async function requireWriter(tx: TenantTx, workspaceId: string, userId: string) {
  const role = await requireActorRole(tx, workspaceId, userId);
  if (!canWrite(role)) throw new HttpError("FORBIDDEN", "Leitores não podem gerar nem compartilhar diagnósticos");
}

interface ShareRow {
  id: string;
  versionId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  accessCount: number;
  lastAccessedAt: Date | null;
  createdAt: Date;
}

function toShare(row: ShareRow, version: number, now: Date): Share {
  return {
    id: row.id,
    versionId: row.versionId,
    version,
    status: row.revokedAt ? "REVOKED" : row.expiresAt <= now ? "EXPIRED" : "ACTIVE",
    expiresAt: row.expiresAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
    accessCount: row.accessCount,
    lastAccessedAt: row.lastAccessedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

const SHARE_SELECT = {
  id: true,
  versionId: true,
  expiresAt: true,
  revokedAt: true,
  accessCount: true,
  lastAccessedAt: true,
  createdAt: true,
} as const;

const VERSION_SELECT = {
  id: true,
  version: true,
  status: true,
  evidenceIds: true,
  content: true,
  pdfBytes: true,
  pdfSha256: true,
  jobId: true,
  createdAt: true,
  readyAt: true,
  shares: { select: SHARE_SELECT, orderBy: { createdAt: "desc" as const } },
} as const;

function toVersion(
  row: {
    id: string;
    version: number;
    status: string;
    evidenceIds: string[];
    content: unknown;
    pdfBytes: number | null;
    pdfSha256: string | null;
    jobId: string;
    createdAt: Date;
    readyAt: Date | null;
    shares: ShareRow[];
  },
  now: Date,
): DiagnosticVersion {
  const issues = z.object({ issues: z.number().int() }).safeParse(row.content);
  return {
    id: row.id,
    version: row.version,
    status: row.status as DiagnosticVersion["status"],
    evidenceCount: row.evidenceIds.length,
    issues: issues.success ? issues.data.issues : null,
    pdfBytes: row.pdfBytes,
    pdfSha256: row.pdfSha256,
    jobId: row.jobId,
    createdAt: row.createdAt.toISOString(),
    readyAt: row.readyAt?.toISOString() ?? null,
    shares: row.shares.map((s) => toShare(s, row.version, now)),
  };
}

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "lead";

export function createDiagnosticsRouter(prisma: PrismaClient, suppressionKey: string): Router {
  const router = Router({ mergeParams: true });

  router.get("/diagnostics", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const now = new Date();
    const rows = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      return tx.diagnostic.findMany({
        where: { organizationId: workspaceId },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        take: 100,
        select: {
          id: true,
          leadId: true,
          currentVersion: true,
          updatedAt: true,
          lead: { select: { name: true } },
          versions: {
            orderBy: { version: "desc" },
            select: { version: true, status: true, shares: { select: { expiresAt: true, revokedAt: true, accessCount: true } } },
          },
        },
      });
    });
    const items: DiagnosticListItem[] = rows.map((d) => {
      const shares = d.versions.flatMap((v) => v.shares);
      return {
        id: d.id,
        leadId: d.leadId,
        leadName: d.lead.name,
        currentVersion: d.currentVersion,
        latestStatus: (d.versions[0]?.status as DiagnosticListItem["latestStatus"]) ?? null,
        activeShares: shares.filter((s) => !s.revokedAt && s.expiresAt > now).length,
        totalAccesses: shares.reduce((sum, s) => sum + s.accessCount, 0),
        updatedAt: d.updatedAt.toISOString(),
      };
    });
    res.json({ items });
  });

  router.get("/leads/:leadId/diagnostic", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, leadId } = parseInput(leadParamsSchema, req.params);
    const now = new Date();
    const row = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      const lead = await tx.lead.findFirst({ where: { id: leadId, organizationId: workspaceId }, select: { id: true } });
      if (!lead) throw new HttpError("NOT_FOUND", "Lead não encontrado");
      return tx.diagnostic.findUnique({
        where: { organizationId_leadId: { organizationId: workspaceId, leadId } },
        select: { id: true, currentVersion: true, versions: { orderBy: { version: "desc" }, select: VERSION_SELECT } },
      });
    });
    const body: LeadDiagnostic = {
      id: row?.id ?? null,
      leadId,
      currentVersion: row?.currentVersion ?? 0,
      versions: row?.versions.map((v) => toVersion(v, now)) ?? [],
    };
    res.json(body);
  });

  /**
   * Gera uma nova versão (RF11): só evidências aprovadas e vigentes do lead. Idempotency-Key
   * obrigatório (API.md); o PDF é montado pelo job DIAGNOSTIC no worker.
   */
  router.post("/leads/:leadId/diagnostics", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, leadId } = parseInput(leadParamsSchema, req.params);
    const idempotencyKey = readIdempotencyKey(req);
    const body = parseInput(createDiagnosticBodySchema, req.body);
    const payloadHash = createHash("sha256")
      .update(JSON.stringify({ leadId, evidenceIds: [...body.evidenceIds].sort() }))
      .digest("hex");
    const jobKey = { organizationId: workspaceId, type: "DIAGNOSTIC", idempotencyKey };
    const now = new Date();

    const findByKey = async (tx: TenantTx) => {
      const job = await tx.job.findUnique({ where: { organizationId_type_idempotencyKey: jobKey } });
      if (!job) return null;
      if (job.payloadHash !== payloadHash) throw new HttpError("CONFLICT", "Idempotency-Key já usada com outros parâmetros");
      return tx.diagnosticVersion.findFirst({ where: { organizationId: workspaceId, jobId: job.id }, select: VERSION_SELECT });
    };

    const outcome = await withUserContext(prisma, userId, async (tx) => {
      await requireWriter(tx, workspaceId, userId);
      const existing = await findByKey(tx);
      if (existing) return { version: existing, created: false };

      const lead = await tx.lead.findFirst({ where: { id: leadId, organizationId: workspaceId }, select: { id: true } });
      if (!lead) throw new HttpError("NOT_FOUND", "Lead não encontrado");
      const evidences = await tx.evidence.findMany({
        where: { organizationId: workspaceId, id: { in: body.evidenceIds } },
        select: {
          id: true,
          leadId: true,
          signalCode: true,
          observedValue: true,
          status: true,
          sourceUrl: true,
          methodologyVersion: true,
          observedAt: true,
          expiresAt: true,
          verifiedAt: true,
        },
      });
      const check = checkSelection(
        leadId,
        body.evidenceIds,
        evidences.map((e) => ({ ...e, signalCode: e.signalCode as SignalCode, status: e.status as EvidenceStatus })),
        now,
      );
      if (!check.ok) throw new HttpError("INVALID_INPUT", check.reason, { invalidIds: check.invalidIds });

      const diagnostic =
        (await tx.diagnostic.findUnique({ where: { organizationId_leadId: { organizationId: workspaceId, leadId } } })) ??
        (await tx.diagnostic.create({ data: { organizationId: workspaceId, leadId, createdBy: userId } }));
      const versionNumber = diagnostic.currentVersion + 1;
      const versionId = randomUUID();
      const job = await tx.job.create({
        data: { ...jobKey, payloadHash, payload: { diagnosticId: diagnostic.id, versionId }, createdBy: userId },
      });
      const version = await tx.diagnosticVersion.create({
        data: {
          id: versionId,
          organizationId: workspaceId,
          diagnosticId: diagnostic.id,
          version: versionNumber,
          evidenceIds: body.evidenceIds,
          jobId: job.id,
          createdBy: userId,
        },
        select: VERSION_SELECT,
      });
      await tx.diagnostic.updateMany({
        where: { id: diagnostic.id, organizationId: workspaceId, currentVersion: diagnostic.currentVersion },
        data: { currentVersion: versionNumber },
      });
      return { version, created: true };
    }).catch(async (err: unknown) => {
      if (!isUniqueViolation(err)) throw err;
      const raced = await withUserContext(prisma, userId, findByKey);
      if (raced) return { version: raced, created: false };
      throw new HttpError("CONFLICT", "Já existe uma busca, importação, auditoria, radar ou diagnóstico em andamento neste workspace. Aguarde.");
    });
    res.status(outcome.created ? 202 : 200).json(toVersion(outcome.version, now));
  });

  /** Download autenticado do PDF de uma versão. */
  router.get("/diagnostic-versions/:versionId/pdf", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, versionId } = parseInput(versionParamsSchema, req.params);
    const row = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      return tx.diagnosticVersion.findFirst({
        where: { id: versionId, organizationId: workspaceId },
        select: { version: true, status: true, pdf: true, diagnostic: { select: { lead: { select: { name: true } } } } },
      });
    });
    if (!row) throw new HttpError("NOT_FOUND", "Versão não encontrada");
    if (row.status !== "READY" || !row.pdf) throw new HttpError("CONFLICT", "O PDF desta versão ainda não está pronto");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="diagnostico-${slug(row.diagnostic.lead.name)}-v${row.version}.pdf"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(Buffer.from(row.pdf));
  });

  /** Cria link público revogável (RF12). O token aparece só nesta resposta. */
  router.post("/diagnostics/:diagnosticId/shares", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, diagnosticId } = parseInput(diagnosticParamsSchema, req.params);
    const body = parseInput(createShareBodySchema, req.body);
    const now = new Date();
    const expiresAt = body.expiresAt ? new Date(body.expiresAt) : new Date(now.getTime() + SHARE_DEFAULT_DAYS * DAY_MS);
    if (expiresAt.getTime() < now.getTime() + 60 * 60 * 1000 || expiresAt.getTime() > now.getTime() + SHARE_MAX_DAYS * DAY_MS) {
      throw new HttpError("INVALID_INPUT", `A validade do link deve ficar entre 1 hora e ${SHARE_MAX_DAYS} dias`);
    }
    const { token, hash } = createShareToken();

    const share = await withUserContext(prisma, userId, async (tx) => {
      await requireWriter(tx, workspaceId, userId);
      const version = await tx.diagnosticVersion.findFirst({
        where: { id: body.versionId, diagnosticId, organizationId: workspaceId },
        select: { version: true, status: true, diagnostic: { select: { lead: { select: { email: true, phone: true } } } } },
      });
      if (!version) throw new HttpError("NOT_FOUND", "Versão não encontrada");
      if (version.status !== "READY") throw new HttpError("CONFLICT", "O PDF desta versão ainda não está pronto");
      if ((await suppressedChannels(tx, workspaceId, suppressionKey, version.diagnostic.lead)).length > 0) {
        throw new HttpError("CONFLICT", "Contato bloqueado: este lead pediu para não ser contatado (opt-out)");
      }
      const row = await tx.diagnosticShare.create({
        data: { organizationId: workspaceId, versionId: body.versionId, tokenHash: hash, expiresAt, createdBy: userId },
        select: SHARE_SELECT,
      });
      return toShare(row, version.version, now);
    });
    const result: CreateShareResult = { share, token, sharePath: `/r/${token}` };
    res.status(201).json(result);
  });

  /** Revoga o link na hora (idempotente). */
  router.delete("/shares/:shareId", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, shareId } = parseInput(shareParamsSchema, req.params);
    await withUserContext(prisma, userId, async (tx) => {
      await requireWriter(tx, workspaceId, userId);
      const share = await tx.diagnosticShare.findFirst({ where: { id: shareId, organizationId: workspaceId }, select: { id: true } });
      if (!share) throw new HttpError("NOT_FOUND", "Link não encontrado");
      await tx.diagnosticShare.updateMany({
        where: { id: shareId, organizationId: workspaceId, revokedAt: null },
        data: { revokedAt: new Date(), revokedBy: userId },
      });
    });
    res.status(204).end();
  });

  return router;
}

/**
 * Rota pública (sem login): devolve o PDF de um link válido. Mesma resposta 404 para token
 * inválido, expirado ou revogado. O token nunca é registrado em log (ADR-010).
 */
export function createPublicReportsRouter(prisma: PrismaClient): Router {
  const router = Router();
  router.get("/reports/:token", async (req, res) => {
    const token = typeof req.params["token"] === "string" ? req.params["token"] : "";
    const rows = isShareTokenFormat(token)
      ? await prisma.$queryRaw<{ pdf: Uint8Array; lead_name: string; version: number }[]>`
          SELECT pdf, lead_name, version FROM app.resolve_report_share(${hashShareToken(token)})`
      : [];
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("Referrer-Policy", "no-referrer");
    const row = rows[0];
    if (!row) throw new HttpError("NOT_FOUND", "Relatório indisponível");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="diagnostico-${slug(row.lead_name)}-v${row.version}.pdf"`);
    res.send(Buffer.from(row.pdf));
  });
  return router;
}
