-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "cnpj" CHAR(14),
ADD COLUMN     "district" TEXT,
ADD COLUMN     "domain" TEXT,
ADD COLUMN     "email" TEXT,
ADD COLUMN     "houseNumber" TEXT,
ADD COLUMN     "latitude" DOUBLE PRECISION,
ADD COLUMN     "longitude" DOUBLE PRECISION,
ADD COLUMN     "municipalityId" INTEGER,
ADD COLUMN     "nameNormalized" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "niche" TEXT,
ADD COLUMN     "phone" TEXT,
ADD COLUMN     "postcode" TEXT,
ADD COLUMN     "street" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "website" TEXT;

-- AlterTable
ALTER TABLE "LeadSource" ADD COLUMN     "attributes" JSONB,
ADD COLUMN     "jobId" UUID,
ADD COLUMN     "license" TEXT;

-- CreateTable
CREATE TABLE "Job" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "idempotencyKey" TEXT NOT NULL,
    "payloadHash" CHAR(64) NOT NULL,
    "payload" JSONB NOT NULL,
    "progress" JSONB NOT NULL DEFAULT '{"total": 0, "processed": 0}',
    "result" JSONB,
    "errors" JSONB NOT NULL DEFAULT '[]',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "runAfter" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedBy" TEXT,
    "lockedUntil" TIMESTAMP(3),
    "cancelRequested" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadDuplicateCandidate" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "existingLeadId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadDuplicateCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Job_status_runAfter_idx" ON "Job"("status", "runAfter");

-- CreateIndex
CREATE INDEX "Job_organizationId_createdAt_idx" ON "Job"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Job_organizationId_id_key" ON "Job"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Job_organizationId_type_idempotencyKey_key" ON "Job"("organizationId", "type", "idempotencyKey");

-- CreateIndex
CREATE INDEX "LeadDuplicateCandidate_organizationId_status_idx" ON "LeadDuplicateCandidate"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "LeadDuplicateCandidate_organizationId_leadId_existingLeadId_key" ON "LeadDuplicateCandidate"("organizationId", "leadId", "existingLeadId");

-- CreateIndex
CREATE INDEX "Lead_organizationId_domain_idx" ON "Lead"("organizationId", "domain");

-- CreateIndex
CREATE INDEX "Lead_organizationId_phone_idx" ON "Lead"("organizationId", "phone");

-- CreateIndex
CREATE INDEX "Lead_organizationId_nameNormalized_municipalityId_idx" ON "Lead"("organizationId", "nameNormalized", "municipalityId");

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_municipalityId_fkey" FOREIGN KEY ("municipalityId") REFERENCES "Municipality"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadDuplicateCandidate" ADD CONSTRAINT "LeadDuplicateCandidate_organizationId_leadId_fkey" FOREIGN KEY ("organizationId", "leadId") REFERENCES "Lead"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadDuplicateCandidate" ADD CONSTRAINT "LeadDuplicateCandidate_organizationId_existingLeadId_fkey" FOREIGN KEY ("organizationId", "existingLeadId") REFERENCES "Lead"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- =====================================================================
-- E04a: fila de jobs (ADR-007), restrições, grants e RLS (escrito à mão)
-- =====================================================================

-- Leads existentes recebem o nome normalizado de forma simples; novos leads vêm normalizados pela aplicação.
UPDATE "Lead" SET "nameNormalized" = lower("name") WHERE "nameNormalized" = '';
ALTER TABLE "Lead" ALTER COLUMN "nameNormalized" DROP DEFAULT;
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_cnpj_digits" CHECK ("cnpj" IS NULL OR "cnpj" ~ '^[0-9]{14}$');
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_coordinates_range" CHECK (
  ("latitude" IS NULL OR "latitude" BETWEEN -90 AND 90) AND ("longitude" IS NULL OR "longitude" BETWEEN -180 AND 180)
);

ALTER TABLE "Job" ADD CONSTRAINT "Job_status_valid"
  CHECK ("status" IN ('QUEUED', 'RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED', 'CANCELED'));
ALTER TABLE "Job" ADD CONSTRAINT "Job_type_valid" CHECK ("type" IN ('OSM_SEARCH'));
ALTER TABLE "Job" ADD CONSTRAINT "Job_attempts_valid" CHECK ("attempts" >= 0 AND "maxAttempts" >= 1);

-- No máximo um job ativo por workspace (concorrência por tenant, garantida pelo banco).
CREATE UNIQUE INDEX "Job_one_active_per_org" ON "Job" ("organizationId") WHERE "status" IN ('QUEUED', 'RUNNING');

ALTER TABLE "LeadDuplicateCandidate" ADD CONSTRAINT "LeadDuplicateCandidate_status_valid"
  CHECK ("status" IN ('OPEN', 'DISMISSED', 'MERGED'));
ALTER TABLE "LeadDuplicateCandidate" ADD CONSTRAINT "LeadDuplicateCandidate_distinct"
  CHECK ("leadId" <> "existingLeadId");

-- Grants: a API só altera colunas de cancelamento do job; o resto passa pelas funções do worker.
GRANT SELECT, INSERT ON "Job" TO app_user;
GRANT UPDATE ("status", "cancelRequested", "finishedAt", "updatedAt") ON "Job" TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON "LeadDuplicateCandidate" TO app_user;

ALTER TABLE "Job" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LeadDuplicateCandidate" ENABLE ROW LEVEL SECURITY;

CREATE POLICY job_select ON "Job" FOR SELECT TO app_user USING (app.is_member("organizationId"));
CREATE POLICY job_insert ON "Job" FOR INSERT TO app_user
  WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}') AND "createdBy" = app.current_user_id());
CREATE POLICY job_update ON "Job" FOR UPDATE TO app_user
  USING (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}'))
  WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}'));

CREATE POLICY lead_duplicate_select ON "LeadDuplicateCandidate" FOR SELECT TO app_user USING (app.is_member("organizationId"));
CREATE POLICY lead_duplicate_insert ON "LeadDuplicateCandidate" FOR INSERT TO app_user
  WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}'));
CREATE POLICY lead_duplicate_update ON "LeadDuplicateCandidate" FOR UPDATE TO app_user
  USING (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}'))
  WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}'));
CREATE POLICY lead_duplicate_delete ON "LeadDuplicateCandidate" FOR DELETE TO app_user
  USING (app.has_role("organizationId", '{OWNER,ADMIN}'));

-- ---------------------------------------------------------------------
-- Funções do worker (SECURITY DEFINER): únicas portas para mudar o estado
-- de execução de um job. Todas exigem que o chamador detenha o lock.
-- ---------------------------------------------------------------------

-- Reserva o próximo job pronto. Jobs com lock expirado (worker morto) são retomados;
-- os que já esgotaram tentativas vão para FAILED.
CREATE FUNCTION app.claim_job(p_worker text, p_lock_seconds int)
  RETURNS TABLE (id uuid, organization_id uuid, created_by uuid, job_type text, payload jsonb, attempts int)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
  BEGIN
    UPDATE public."Job" j
       SET "status" = 'FAILED', "finishedAt" = now(), "lockedBy" = NULL, "lockedUntil" = NULL, "updatedAt" = now(),
           "errors" = j."errors" || jsonb_build_array(jsonb_build_object('scope', 'job', 'message', 'Tempo de execução esgotado nas tentativas permitidas'))
     WHERE j."status" = 'RUNNING' AND j."lockedUntil" < now() AND j."attempts" >= j."maxAttempts";

    RETURN QUERY
    WITH next AS (
      SELECT q."id" FROM public."Job" q
       WHERE NOT q."cancelRequested"
         AND ((q."status" = 'QUEUED' AND q."runAfter" <= now())
           OR (q."status" = 'RUNNING' AND q."lockedUntil" < now()))
       ORDER BY q."runAfter", q."createdAt"
       FOR UPDATE SKIP LOCKED
       LIMIT 1
    )
    UPDATE public."Job" j
       SET "status" = 'RUNNING', "attempts" = j."attempts" + 1, "lockedBy" = p_worker,
           "lockedUntil" = now() + make_interval(secs => p_lock_seconds),
           "startedAt" = coalesce(j."startedAt", now()), "updatedAt" = now()
      FROM next
     WHERE j."id" = next."id"
    RETURNING j."id", j."organizationId", j."createdBy", j."type", j."payload", j."attempts";
  END
  $$;

-- Renova o lock e grava progresso. Retorna cancelRequested; NULL se o worker perdeu o lock.
CREATE FUNCTION app.heartbeat_job(p_id uuid, p_worker text, p_lock_seconds int, p_progress jsonb)
  RETURNS boolean
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
    UPDATE public."Job"
       SET "lockedUntil" = now() + make_interval(secs => p_lock_seconds), "progress" = p_progress, "updatedAt" = now()
     WHERE "id" = p_id AND "lockedBy" = p_worker AND "status" = 'RUNNING'
    RETURNING "cancelRequested"
  $$;

-- Finaliza o job com o resultado; só quem detém o lock consegue.
CREATE FUNCTION app.complete_job(p_id uuid, p_worker text, p_status text, p_result jsonb, p_errors jsonb)
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
  BEGIN
    IF p_status NOT IN ('SUCCEEDED', 'PARTIAL', 'FAILED', 'CANCELED') THEN
      RAISE EXCEPTION 'status final inválido: %', p_status USING ERRCODE = '22023';
    END IF;
    UPDATE public."Job"
       SET "status" = p_status, "result" = p_result, "errors" = p_errors, "finishedAt" = now(),
           "lockedBy" = NULL, "lockedUntil" = NULL, "updatedAt" = now()
     WHERE "id" = p_id AND "lockedBy" = p_worker AND "status" = 'RUNNING';
    RETURN FOUND;
  END
  $$;

-- Falha transitória: reagenda com backoff exponencial e jitter, ou FAILED se esgotou (papel de DLQ).
CREATE FUNCTION app.retry_or_fail_job(p_id uuid, p_worker text, p_error text, p_base_delay_seconds int)
  RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
  DECLARE
    v_status text;
  BEGIN
    UPDATE public."Job" j
       SET "status" = CASE WHEN j."attempts" >= j."maxAttempts" THEN 'FAILED' ELSE 'QUEUED' END,
           "runAfter" = now() + make_interval(secs => p_base_delay_seconds * power(2, greatest(j."attempts" - 1, 0)) * (0.5 + random())),
           "finishedAt" = CASE WHEN j."attempts" >= j."maxAttempts" THEN now() ELSE NULL END,
           "errors" = j."errors" || jsonb_build_array(jsonb_build_object('scope', 'job', 'message', left(p_error, 500))),
           "lockedBy" = NULL, "lockedUntil" = NULL, "updatedAt" = now()
     WHERE j."id" = p_id AND j."lockedBy" = p_worker AND j."status" = 'RUNNING'
    RETURNING j."status" INTO v_status;
    RETURN v_status;
  END
  $$;

REVOKE EXECUTE ON FUNCTION app.claim_job(text, int), app.heartbeat_job(uuid, text, int, jsonb),
  app.complete_job(uuid, text, text, jsonb, jsonb), app.retry_or_fail_job(uuid, text, text, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.claim_job(text, int), app.heartbeat_job(uuid, text, int, jsonb),
  app.complete_job(uuid, text, text, jsonb, jsonb), app.retry_or_fail_job(uuid, text, text, int) TO app_user;
