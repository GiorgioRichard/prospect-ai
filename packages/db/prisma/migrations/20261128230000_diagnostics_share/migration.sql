-- CreateTable
CREATE TABLE "Diagnostic" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "currentVersion" INTEGER NOT NULL DEFAULT 0,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Diagnostic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiagnosticVersion" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "diagnosticId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "evidenceIds" UUID[],
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "content" JSONB,
    "pdf" BYTEA,
    "pdfSha256" CHAR(64),
    "pdfBytes" INTEGER,
    "jobId" UUID NOT NULL,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readyAt" TIMESTAMP(3),

    CONSTRAINT "DiagnosticVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiagnosticShare" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokedBy" UUID,
    "accessCount" INTEGER NOT NULL DEFAULT 0,
    "lastAccessedAt" TIMESTAMP(3),
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiagnosticShare_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Diagnostic_organizationId_id_key" ON "Diagnostic"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Diagnostic_organizationId_leadId_key" ON "Diagnostic"("organizationId", "leadId");

-- CreateIndex
CREATE UNIQUE INDEX "DiagnosticVersion_organizationId_id_key" ON "DiagnosticVersion"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DiagnosticVersion_diagnosticId_version_key" ON "DiagnosticVersion"("diagnosticId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "DiagnosticShare_tokenHash_key" ON "DiagnosticShare"("tokenHash");

-- CreateIndex
CREATE INDEX "DiagnosticShare_organizationId_versionId_idx" ON "DiagnosticShare"("organizationId", "versionId");

-- AddForeignKey
ALTER TABLE "Diagnostic" ADD CONSTRAINT "Diagnostic_organizationId_leadId_fkey" FOREIGN KEY ("organizationId", "leadId") REFERENCES "Lead"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiagnosticVersion" ADD CONSTRAINT "DiagnosticVersion_organizationId_diagnosticId_fkey" FOREIGN KEY ("organizationId", "diagnosticId") REFERENCES "Diagnostic"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiagnosticVersion" ADD CONSTRAINT "DiagnosticVersion_organizationId_jobId_fkey" FOREIGN KEY ("organizationId", "jobId") REFERENCES "Job"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiagnosticShare" ADD CONSTRAINT "DiagnosticShare_organizationId_versionId_fkey" FOREIGN KEY ("organizationId", "versionId") REFERENCES "DiagnosticVersion"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- =====================================================================
-- E10: diagnóstico em PDF e link público revogável (escrito à mão; ADR-010)
-- =====================================================================

ALTER TABLE "Job" DROP CONSTRAINT "Job_type_valid";
ALTER TABLE "Job" ADD CONSTRAINT "Job_type_valid" CHECK ("type" IN ('OSM_SEARCH', 'CSV_IMPORT', 'AUDIT', 'RADAR', 'DIAGNOSTIC'));

ALTER TABLE "Diagnostic" ADD CONSTRAINT "Diagnostic_version_valid" CHECK ("currentVersion" >= 0);
ALTER TABLE "DiagnosticVersion" ALTER COLUMN "evidenceIds" SET NOT NULL;
ALTER TABLE "DiagnosticVersion" ADD CONSTRAINT "DiagnosticVersion_status_valid" CHECK ("status" IN ('PENDING', 'READY', 'FAILED'));
ALTER TABLE "DiagnosticVersion" ADD CONSTRAINT "DiagnosticVersion_ready_consistent" CHECK (
  ("status" = 'READY') = ("pdf" IS NOT NULL AND "pdfSha256" IS NOT NULL AND "content" IS NOT NULL AND "readyAt" IS NOT NULL)
);
ALTER TABLE "DiagnosticVersion" ADD CONSTRAINT "DiagnosticVersion_evidences_valid" CHECK (
  "version" >= 1 AND cardinality("evidenceIds") BETWEEN 1 AND 30
);
ALTER TABLE "DiagnosticShare" ADD CONSTRAINT "DiagnosticShare_hash_format" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$');
ALTER TABLE "DiagnosticShare" ADD CONSTRAINT "DiagnosticShare_expiry_valid" CHECK (
  "expiresAt" > "createdAt" AND "expiresAt" <= "createdAt" + interval '90 days 1 minute'
);

-- Versão: só sai de PENDING uma vez (o worker grava PDF e conteúdo); escolha de evidências e número não mudam.
CREATE FUNCTION app.diagnostic_version_guard_update()
  RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
  BEGIN
    IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
       OR NEW."diagnosticId" IS DISTINCT FROM OLD."diagnosticId"
       OR NEW."version" IS DISTINCT FROM OLD."version"
       OR NEW."evidenceIds" IS DISTINCT FROM OLD."evidenceIds"
       OR NEW."jobId" IS DISTINCT FROM OLD."jobId"
       OR NEW."createdBy" IS DISTINCT FROM OLD."createdBy"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
      RAISE EXCEPTION 'versão de diagnóstico é imutável' USING ERRCODE = '55000';
    END IF;
    IF OLD."status" <> 'PENDING' THEN
      RAISE EXCEPTION 'versão de diagnóstico já finalizada não pode mudar' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END
  $$;
REVOKE EXECUTE ON FUNCTION app.diagnostic_version_guard_update() FROM PUBLIC;
CREATE TRIGGER diagnostic_version_guard_update BEFORE UPDATE ON "DiagnosticVersion"
  FOR EACH ROW EXECUTE FUNCTION app.diagnostic_version_guard_update();

-- RLS: membros leem; quem escreve cria. Sem DELETE para app_user.
GRANT SELECT, INSERT ON "Diagnostic", "DiagnosticVersion", "DiagnosticShare" TO app_user;
GRANT UPDATE ("currentVersion", "updatedAt") ON "Diagnostic" TO app_user;
GRANT UPDATE ("status", "content", "pdf", "pdfSha256", "pdfBytes", "readyAt") ON "DiagnosticVersion" TO app_user;
GRANT UPDATE ("revokedAt", "revokedBy") ON "DiagnosticShare" TO app_user;
ALTER TABLE "Diagnostic" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DiagnosticVersion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DiagnosticShare" ENABLE ROW LEVEL SECURITY;

CREATE POLICY diagnostic_select ON "Diagnostic" FOR SELECT TO app_user USING (app.is_member("organizationId"));
CREATE POLICY diagnostic_insert ON "Diagnostic" FOR INSERT TO app_user
  WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}') AND "createdBy" = app.current_user_id());
CREATE POLICY diagnostic_update ON "Diagnostic" FOR UPDATE TO app_user
  USING (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}')) WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}'));

CREATE POLICY diagnostic_version_select ON "DiagnosticVersion" FOR SELECT TO app_user USING (app.is_member("organizationId"));
CREATE POLICY diagnostic_version_insert ON "DiagnosticVersion" FOR INSERT TO app_user
  WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}') AND "createdBy" = app.current_user_id() AND "status" = 'PENDING');
CREATE POLICY diagnostic_version_update ON "DiagnosticVersion" FOR UPDATE TO app_user
  USING (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}')) WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}'));

CREATE POLICY diagnostic_share_select ON "DiagnosticShare" FOR SELECT TO app_user USING (app.is_member("organizationId"));
CREATE POLICY diagnostic_share_insert ON "DiagnosticShare" FOR INSERT TO app_user
  WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}') AND "createdBy" = app.current_user_id() AND "revokedAt" IS NULL);
CREATE POLICY diagnostic_share_update ON "DiagnosticShare" FOR UPDATE TO app_user
  USING (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}'))
  WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}') AND "revokedBy" = app.current_user_id());

-- Acesso público (sem usuário): devolve o PDF só de link válido, não expirado e não revogado, e conta o acesso.
-- SECURITY DEFINER porque a rota pública não tem contexto de workspace; recebe só o hash do token.
CREATE FUNCTION app.resolve_report_share(p_token_hash text)
  RETURNS TABLE (pdf bytea, lead_name text, version int)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
  DECLARE
    v_share uuid;
  BEGIN
    IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
      RETURN;
    END IF;
    UPDATE public."DiagnosticShare" s
       SET "accessCount" = s."accessCount" + 1, "lastAccessedAt" = now()
     WHERE s."tokenHash" = p_token_hash AND s."revokedAt" IS NULL AND s."expiresAt" > now()
       AND EXISTS (SELECT 1 FROM public."DiagnosticVersion" v WHERE v."id" = s."versionId" AND v."status" = 'READY')
     RETURNING s."id" INTO v_share;
    IF v_share IS NULL THEN
      RETURN;
    END IF;
    RETURN QUERY
      SELECT v."pdf", l."name", v."version"
        FROM public."DiagnosticShare" s
        JOIN public."DiagnosticVersion" v ON v."id" = s."versionId"
        JOIN public."Diagnostic" d ON d."id" = v."diagnosticId"
        JOIN public."Lead" l ON l."id" = d."leadId"
       WHERE s."id" = v_share;
  END
  $$;
REVOKE EXECUTE ON FUNCTION app.resolve_report_share(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.resolve_report_share(text) TO app_user;
