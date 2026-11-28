

-- CreateTable
CREATE TABLE "RadarRun" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "weekStart" DATE NOT NULL,
    "trigger" TEXT NOT NULL,
    "jobId" UUID NOT NULL,
    "methodologyVersion" TEXT NOT NULL,
    "profileSnapshot" JSONB,
    "candidates" INTEGER NOT NULL DEFAULT 0,
    "itemCount" INTEGER NOT NULL DEFAULT 0,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "RadarRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RadarItem" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "rank" INTEGER NOT NULL,
    "service" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "scoreClass" TEXT NOT NULL,
    "coverage" DOUBLE PRECISION NOT NULL,
    "confidence" TEXT NOT NULL,
    "factors" JSONB NOT NULL,
    "evidenceIds" UUID[],
    "action" TEXT NOT NULL,
    "latestEvidenceAt" TIMESTAMP(3),
    "services" JSONB NOT NULL,

    CONSTRAINT "RadarItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RadarFeedback" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "relevant" BOOLEAN NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RadarFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RadarRun_organizationId_weekStart_idx" ON "RadarRun"("organizationId", "weekStart");

-- CreateIndex
CREATE UNIQUE INDEX "RadarRun_organizationId_id_key" ON "RadarRun"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RadarRun_organizationId_profileId_weekStart_key" ON "RadarRun"("organizationId", "profileId", "weekStart");

-- CreateIndex
CREATE INDEX "RadarItem_organizationId_runId_rank_idx" ON "RadarItem"("organizationId", "runId", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "RadarItem_organizationId_id_key" ON "RadarItem"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RadarItem_runId_leadId_key" ON "RadarItem"("runId", "leadId");

-- CreateIndex
CREATE UNIQUE INDEX "RadarItem_runId_rank_key" ON "RadarItem"("runId", "rank");

-- CreateIndex
CREATE INDEX "RadarFeedback_organizationId_itemId_idx" ON "RadarFeedback"("organizationId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "RadarFeedback_itemId_userId_key" ON "RadarFeedback"("itemId", "userId");

-- AddForeignKey
ALTER TABLE "RadarRun" ADD CONSTRAINT "RadarRun_organizationId_profileId_fkey" FOREIGN KEY ("organizationId", "profileId") REFERENCES "CommercialProfile"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RadarRun" ADD CONSTRAINT "RadarRun_organizationId_jobId_fkey" FOREIGN KEY ("organizationId", "jobId") REFERENCES "Job"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RadarItem" ADD CONSTRAINT "RadarItem_organizationId_runId_fkey" FOREIGN KEY ("organizationId", "runId") REFERENCES "RadarRun"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RadarItem" ADD CONSTRAINT "RadarItem_organizationId_leadId_fkey" FOREIGN KEY ("organizationId", "leadId") REFERENCES "Lead"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RadarFeedback" ADD CONSTRAINT "RadarFeedback_organizationId_itemId_fkey" FOREIGN KEY ("organizationId", "itemId") REFERENCES "RadarItem"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- =====================================================================
-- E07: score e radar semanal (escrito à mão)
-- =====================================================================

ALTER TABLE "Job" DROP CONSTRAINT "Job_type_valid";
ALTER TABLE "Job" ADD CONSTRAINT "Job_type_valid" CHECK ("type" IN ('OSM_SEARCH', 'CSV_IMPORT', 'AUDIT', 'RADAR'));

ALTER TABLE "RadarRun" ADD CONSTRAINT "RadarRun_trigger_valid" CHECK ("trigger" IN ('MANUAL', 'SCHEDULED'));
ALTER TABLE "RadarRun" ADD CONSTRAINT "RadarRun_week_is_monday" CHECK (extract(isodow FROM "weekStart") = 1);
ALTER TABLE "RadarRun" ADD CONSTRAINT "RadarRun_counts_valid" CHECK ("candidates" >= 0 AND "itemCount" >= 0 AND "itemCount" <= 200);
ALTER TABLE "RadarItem" ADD CONSTRAINT "RadarItem_values_valid" CHECK (
  "rank" >= 1 AND "points" BETWEEN 0 AND 100 AND "coverage" BETWEEN 0 AND 1
  AND "scoreClass" IN ('A', 'B', 'C') AND "confidence" IN ('HIGH', 'MEDIUM', 'LOW')
  AND "action" IN ('PREPARE_DIAGNOSTIC', 'REVIEW_EVIDENCE', 'AUDIT_SITE', 'ADD_WEBSITE', 'MONITOR')
);
ALTER TABLE "RadarFeedback" ADD CONSTRAINT "RadarFeedback_note_length" CHECK ("note" IS NULL OR length("note") <= 500);
ALTER TABLE "RadarItem" ALTER COLUMN "evidenceIds" SET NOT NULL;

-- RLS: membros leem; quem escreve cria. Snapshot (RadarItem) só de acréscimo; da execução só mudam os contadores.
GRANT SELECT, INSERT ON "RadarRun", "RadarItem" TO app_user;
GRANT UPDATE ("profileSnapshot", "candidates", "itemCount", "completedAt") ON "RadarRun" TO app_user;
GRANT SELECT, INSERT, UPDATE ON "RadarFeedback" TO app_user;
ALTER TABLE "RadarRun" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RadarItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RadarFeedback" ENABLE ROW LEVEL SECURITY;

CREATE POLICY radar_run_select ON "RadarRun" FOR SELECT TO app_user USING (app.is_member("organizationId"));
CREATE POLICY radar_run_insert ON "RadarRun" FOR INSERT TO app_user WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}'));
CREATE POLICY radar_run_update ON "RadarRun" FOR UPDATE TO app_user
  USING (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}')) WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}'));
CREATE POLICY radar_item_select ON "RadarItem" FOR SELECT TO app_user USING (app.is_member("organizationId"));
CREATE POLICY radar_item_insert ON "RadarItem" FOR INSERT TO app_user WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}'));
CREATE POLICY radar_feedback_select ON "RadarFeedback" FOR SELECT TO app_user USING (app.is_member("organizationId"));
CREATE POLICY radar_feedback_insert ON "RadarFeedback" FOR INSERT TO app_user
  WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}') AND "userId" = app.current_user_id());
CREATE POLICY radar_feedback_update ON "RadarFeedback" FOR UPDATE TO app_user
  USING ("userId" = app.current_user_id() AND app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}'))
  WITH CHECK ("userId" = app.current_user_id() AND app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}'));

-- Agendamento semanal: cria o job RADAR da semana para cada perfil que ainda não tem execução.
-- Roda em nome de quem editou o perfil por último, se ainda tiver papel de escrita; senão pula.
-- Workspace com job ativo também é pulado (índice Job_one_active_per_org) e tentado de novo depois.
-- SECURITY DEFINER porque o worker roda sem contexto de usuário; só cria jobs e devolve a contagem.
CREATE FUNCTION app.enqueue_weekly_radars(p_week_start date)
  RETURNS int
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
  DECLARE
    p record;
    v_job uuid;
    v_payload jsonb;
    v_count int := 0;
  BEGIN
    IF extract(isodow FROM p_week_start) <> 1 THEN
      RAISE EXCEPTION 'semana deve começar na segunda-feira' USING ERRCODE = '22023';
    END IF;
    FOR p IN
      SELECT cp."id", cp."organizationId", cp."updatedBy"
        FROM public."CommercialProfile" cp
       WHERE NOT EXISTS (SELECT 1 FROM public."RadarRun" r
                          WHERE r."organizationId" = cp."organizationId" AND r."profileId" = cp."id" AND r."weekStart" = p_week_start)
         AND EXISTS (SELECT 1 FROM public."Membership" m
                      WHERE m."organizationId" = cp."organizationId" AND m."userId" = cp."updatedBy"
                        AND m."role" IN ('OWNER', 'ADMIN', 'MEMBER'))
       ORDER BY cp."organizationId", cp."createdAt", cp."id"
    LOOP
      BEGIN
        v_job := gen_random_uuid();
        v_payload := jsonb_build_object('profileId', p."id", 'weekStart', to_char(p_week_start, 'YYYY-MM-DD'));
        INSERT INTO public."Job" ("id", "organizationId", "type", "idempotencyKey", "payloadHash", "payload", "createdBy", "updatedAt")
        VALUES (v_job, p."organizationId", 'RADAR', 'radar-weekly-' || p."id" || '-' || to_char(p_week_start, 'YYYYMMDD'),
                encode(sha256(convert_to(v_payload::text, 'UTF8')), 'hex'), v_payload, p."updatedBy", now());
        INSERT INTO public."RadarRun" ("id", "organizationId", "profileId", "weekStart", "trigger", "jobId", "methodologyVersion", "createdBy")
        VALUES (gen_random_uuid(), p."organizationId", p."id", p_week_start, 'SCHEDULED', v_job, 'score-v1-proposed', p."updatedBy");
        v_count := v_count + 1;
      EXCEPTION WHEN unique_violation THEN
        -- Job ativo no workspace ou execução criada em paralelo: tenta na próxima varredura.
        NULL;
      END;
    END LOOP;
    RETURN v_count;
  END
  $$;
REVOKE EXECUTE ON FUNCTION app.enqueue_weekly_radars(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.enqueue_weekly_radars(date) TO app_user;
