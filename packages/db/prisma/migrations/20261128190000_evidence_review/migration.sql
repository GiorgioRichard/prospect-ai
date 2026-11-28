-- CreateTable
CREATE TABLE "EvidenceReview" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "evidenceId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "decision" TEXT,
    "fromStatus" TEXT NOT NULL,
    "toStatus" TEXT NOT NULL,
    "note" TEXT,
    "reviewerId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvidenceReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EvidenceReview_organizationId_evidenceId_createdAt_idx" ON "EvidenceReview"("organizationId", "evidenceId", "createdAt");

-- CreateIndex
CREATE INDEX "EvidenceReview_organizationId_reason_createdAt_idx" ON "EvidenceReview"("organizationId", "reason", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Evidence_organizationId_id_key" ON "Evidence"("organizationId", "id");

-- AddForeignKey
ALTER TABLE "EvidenceReview" ADD CONSTRAINT "EvidenceReview_organizationId_evidenceId_fkey" FOREIGN KEY ("organizationId", "evidenceId") REFERENCES "Evidence"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- =====================================================================
-- E06: revisão, expiração e histórico de evidências (escrito à mão)
-- =====================================================================

ALTER TABLE "EvidenceReview" ADD CONSTRAINT "EvidenceReview_reason_valid" CHECK ("reason" IN ('HUMAN', 'TTL', 'CONFLICT'));
ALTER TABLE "EvidenceReview" ADD CONSTRAINT "EvidenceReview_decision_valid" CHECK (
  ("reason" = 'HUMAN' AND "decision" IN ('APPROVE', 'REJECT') AND "reviewerId" IS NOT NULL)
  OR ("reason" <> 'HUMAN' AND "decision" IS NULL)
);
ALTER TABLE "EvidenceReview" ADD CONSTRAINT "EvidenceReview_reject_needs_note" CHECK (
  "decision" IS DISTINCT FROM 'REJECT' OR length(btrim(coalesce("note", ''))) > 0
);
ALTER TABLE "EvidenceReview" ADD CONSTRAINT "EvidenceReview_note_length" CHECK ("note" IS NULL OR length("note") <= 1000);
ALTER TABLE "EvidenceReview" ADD CONSTRAINT "EvidenceReview_status_valid" CHECK (
  "fromStatus" IN ('DETECTED', 'PENDING_REVIEW', 'AUTO_VERIFIED', 'HUMAN_VERIFIED', 'REJECTED', 'EXPIRED', 'RESOLVED', 'INCONCLUSIVE')
  AND "toStatus" IN ('DETECTED', 'PENDING_REVIEW', 'AUTO_VERIFIED', 'HUMAN_VERIFIED', 'REJECTED', 'EXPIRED', 'RESOLVED', 'INCONCLUSIVE')
);

-- Histórico só de acréscimo: sem UPDATE/DELETE para app_user (a cascata da evidência continua valendo).
GRANT SELECT, INSERT ON "EvidenceReview" TO app_user;
ALTER TABLE "EvidenceReview" ENABLE ROW LEVEL SECURITY;
CREATE POLICY evidence_review_select ON "EvidenceReview" FOR SELECT TO app_user USING (app.is_member("organizationId"));
-- Revisão humana sempre em nome de quem está logado; TTL só pela função de expiração.
CREATE POLICY evidence_review_insert ON "EvidenceReview" FOR INSERT TO app_user WITH CHECK (
  app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}')
  AND (("reason" = 'HUMAN' AND "reviewerId" = app.current_user_id()) OR ("reason" = 'CONFLICT' AND "reviewerId" IS NULL))
);

-- O que foi observado é imutável; só estado, revisor e data de revisão mudam (leadId muda ao juntar duplicatas).
-- Evidência expirada não volta a valer: é preciso auditar de novo.
CREATE FUNCTION app.evidence_guard_update()
  RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
  BEGIN
    IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
       OR NEW."signalCode" IS DISTINCT FROM OLD."signalCode"
       OR NEW."sourceUrl" IS DISTINCT FROM OLD."sourceUrl"
       OR NEW."observedValue" IS DISTINCT FROM OLD."observedValue"
       OR NEW."methodologyVersion" IS DISTINCT FROM OLD."methodologyVersion"
       OR NEW."observedAt" IS DISTINCT FROM OLD."observedAt"
       OR NEW."expiresAt" IS DISTINCT FROM OLD."expiresAt"
       OR NEW."jobId" IS DISTINCT FROM OLD."jobId" THEN
      RAISE EXCEPTION 'o que foi observado numa evidência não pode ser alterado' USING ERRCODE = '55000';
    END IF;
    IF OLD."status" = 'EXPIRED' AND NEW."status" <> 'EXPIRED' THEN
      RAISE EXCEPTION 'evidência expirada não pode mudar de estado' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END
  $$;
REVOKE EXECUTE ON FUNCTION app.evidence_guard_update() FROM PUBLIC;
CREATE TRIGGER evidence_guard_update BEFORE UPDATE ON "Evidence" FOR EACH ROW EXECUTE FUNCTION app.evidence_guard_update();

-- Fila de revisão e varredura de expiração.
CREATE INDEX "Evidence_review_queue_idx" ON "Evidence" ("organizationId", "observedAt" DESC, "id" DESC)
  WHERE "status" IN ('DETECTED', 'PENDING_REVIEW', 'AUTO_VERIFIED');
CREATE INDEX "Evidence_expiry_due_idx" ON "Evidence" ("expiresAt")
  WHERE "expiresAt" IS NOT NULL AND "status" IN ('DETECTED', 'PENDING_REVIEW', 'AUTO_VERIFIED', 'HUMAN_VERIFIED', 'INCONCLUSIVE');

-- Marca como EXPIRED as evidências vencidas (todos os workspaces) e registra no histórico.
-- SECURITY DEFINER porque o worker roda sem contexto de usuário; só muda estado e devolve a contagem.
-- REJECTED continua REJECTED: a decisão humana sobre aquela observação não "vence".
CREATE FUNCTION app.expire_evidences(p_limit int DEFAULT 5000)
  RETURNS int
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
  DECLARE
    v_count int;
  BEGIN
    WITH due AS (
      SELECT "id", "status" FROM public."Evidence"
       WHERE "expiresAt" IS NOT NULL AND "expiresAt" <= now()
         AND "status" IN ('DETECTED', 'PENDING_REVIEW', 'AUTO_VERIFIED', 'HUMAN_VERIFIED', 'INCONCLUSIVE')
       ORDER BY "expiresAt"
       LIMIT greatest(1, least(p_limit, 50000))
       FOR UPDATE SKIP LOCKED
    ), upd AS (
      UPDATE public."Evidence" e SET "status" = 'EXPIRED'
        FROM due WHERE e."id" = due."id"
      RETURNING e."id", e."organizationId", due."status" AS from_status
    )
    INSERT INTO public."EvidenceReview" ("id", "organizationId", "evidenceId", "reason", "fromStatus", "toStatus")
    SELECT gen_random_uuid(), upd."organizationId", upd."id", 'TTL', upd.from_status, 'EXPIRED' FROM upd;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
  END
  $$;
REVOKE EXECUTE ON FUNCTION app.expire_evidences(int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.expire_evidences(int) TO app_user;
