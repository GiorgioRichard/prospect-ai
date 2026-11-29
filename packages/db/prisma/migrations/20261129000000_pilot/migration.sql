-- CreateTable
CREATE TABLE "PilotPlan" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "segments" TEXT[],
    "municipalityIds" INTEGER[],
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "targetCompanies" INTEGER NOT NULL DEFAULT 300,
    "precisionTarget" DOUBLE PRECISION NOT NULL DEFAULT 0.9,
    "sampleTarget" INTEGER NOT NULL DEFAULT 100,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PilotPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PilotCost" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "hours" DOUBLE PRECISION,
    "hourlyRateCents" INTEGER,
    "amountCents" INTEGER NOT NULL,
    "incurredOn" DATE NOT NULL,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PilotCost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PilotGateCheck" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "gate" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "checkedBy" UUID NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PilotGateCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PilotDecision" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "decision" TEXT NOT NULL,
    "justification" TEXT NOT NULL,
    "metrics" JSONB NOT NULL,
    "gates" JSONB NOT NULL,
    "decidedBy" UUID NOT NULL,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PilotDecision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PilotPlan_organizationId_status_idx" ON "PilotPlan"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PilotPlan_organizationId_id_key" ON "PilotPlan"("organizationId", "id");

-- CreateIndex
CREATE INDEX "PilotCost_organizationId_planId_idx" ON "PilotCost"("organizationId", "planId");

-- CreateIndex
CREATE UNIQUE INDEX "PilotGateCheck_planId_gate_key" ON "PilotGateCheck"("planId", "gate");

-- CreateIndex
CREATE UNIQUE INDEX "PilotDecision_organizationId_planId_key" ON "PilotDecision"("organizationId", "planId");

-- AddForeignKey
ALTER TABLE "PilotCost" ADD CONSTRAINT "PilotCost_organizationId_planId_fkey" FOREIGN KEY ("organizationId", "planId") REFERENCES "PilotPlan"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PilotGateCheck" ADD CONSTRAINT "PilotGateCheck_organizationId_planId_fkey" FOREIGN KEY ("organizationId", "planId") REFERENCES "PilotPlan"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PilotDecision" ADD CONSTRAINT "PilotDecision_organizationId_planId_fkey" FOREIGN KEY ("organizationId", "planId") REFERENCES "PilotPlan"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- =====================================================================
-- E11: piloto, métricas e decisão go/no-go (escrito à mão)
-- =====================================================================

ALTER TABLE "PilotPlan" ADD CONSTRAINT "PilotPlan_status_valid" CHECK ("status" IN ('ACTIVE', 'CLOSED'));
ALTER TABLE "PilotPlan" ADD CONSTRAINT "PilotPlan_values_valid" CHECK (
  length(btrim("name")) BETWEEN 1 AND 100
  AND "endDate" >= "startDate"
  AND "targetCompanies" BETWEEN 1 AND 100000
  AND "precisionTarget" > 0 AND "precisionTarget" <= 1
  AND "sampleTarget" BETWEEN 1 AND 100000
  AND cardinality("segments") BETWEEN 1 AND 10
  AND cardinality("municipalityIds") BETWEEN 1 AND 100
);
ALTER TABLE "PilotPlan" ALTER COLUMN "segments" SET NOT NULL;
ALTER TABLE "PilotPlan" ALTER COLUMN "municipalityIds" SET NOT NULL;
-- No máximo um piloto ativo por workspace.
CREATE UNIQUE INDEX "PilotPlan_one_active_per_org" ON "PilotPlan" ("organizationId") WHERE "status" = 'ACTIVE';

ALTER TABLE "PilotCost" ADD CONSTRAINT "PilotCost_values_valid" CHECK (
  length(btrim("description")) BETWEEN 1 AND 200
  AND "amountCents" BETWEEN 0 AND 1000000000
  AND ("hours" IS NULL OR "hours" BETWEEN 0 AND 10000)
  AND ("hourlyRateCents" IS NULL OR "hourlyRateCents" BETWEEN 0 AND 10000000)
);
ALTER TABLE "PilotGateCheck" ADD CONSTRAINT "PilotGateCheck_values_valid" CHECK (
  "gate" IN ('G1_ISOLATION', 'G2_SOURCES', 'HMAC_KEY_BACKUP', 'PROXY_LOGS', 'RESTORE_DRILL', 'PENTEST', 'LEGAL_REVIEW')
  AND "status" IN ('PASS', 'FAIL', 'PENDING')
  AND length(btrim("note")) BETWEEN 1 AND 1000
);
ALTER TABLE "PilotDecision" ADD CONSTRAINT "PilotDecision_values_valid" CHECK (
  "decision" IN ('GO', 'NO_GO', 'ITERATE') AND length(btrim("justification")) BETWEEN 10 AND 2000
);

-- RLS: membros leem; OWNER/ADMIN gerenciam. Decisão é imutável (SELECT/INSERT).
GRANT SELECT, INSERT, UPDATE ON "PilotPlan" TO app_user;
GRANT SELECT, INSERT, DELETE ON "PilotCost" TO app_user;
GRANT SELECT, INSERT, UPDATE ON "PilotGateCheck" TO app_user;
GRANT SELECT, INSERT ON "PilotDecision" TO app_user;
ALTER TABLE "PilotPlan" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PilotCost" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PilotGateCheck" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PilotDecision" ENABLE ROW LEVEL SECURITY;

CREATE POLICY pilot_plan_select ON "PilotPlan" FOR SELECT TO app_user USING (app.is_member("organizationId"));
CREATE POLICY pilot_plan_insert ON "PilotPlan" FOR INSERT TO app_user
  WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN}') AND "createdBy" = app.current_user_id());
CREATE POLICY pilot_plan_update ON "PilotPlan" FOR UPDATE TO app_user
  USING (app.has_role("organizationId", '{OWNER,ADMIN}')) WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN}'));

CREATE POLICY pilot_cost_select ON "PilotCost" FOR SELECT TO app_user USING (app.is_member("organizationId"));
CREATE POLICY pilot_cost_insert ON "PilotCost" FOR INSERT TO app_user
  WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN}') AND "createdBy" = app.current_user_id());
CREATE POLICY pilot_cost_delete ON "PilotCost" FOR DELETE TO app_user USING (app.has_role("organizationId", '{OWNER,ADMIN}'));

CREATE POLICY pilot_gate_select ON "PilotGateCheck" FOR SELECT TO app_user USING (app.is_member("organizationId"));
CREATE POLICY pilot_gate_insert ON "PilotGateCheck" FOR INSERT TO app_user
  WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN}') AND "checkedBy" = app.current_user_id());
CREATE POLICY pilot_gate_update ON "PilotGateCheck" FOR UPDATE TO app_user
  USING (app.has_role("organizationId", '{OWNER,ADMIN}'))
  WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN}') AND "checkedBy" = app.current_user_id());

CREATE POLICY pilot_decision_select ON "PilotDecision" FOR SELECT TO app_user USING (app.is_member("organizationId"));
CREATE POLICY pilot_decision_insert ON "PilotDecision" FOR INSERT TO app_user
  WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN}') AND "decidedBy" = app.current_user_id());

-- Plano encerrado (com decisão) não muda mais, nem seus custos e gates.
CREATE FUNCTION app.pilot_plan_closed_guard()
  RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
  BEGIN
    IF OLD."status" = 'CLOSED' THEN
      RAISE EXCEPTION 'piloto encerrado não pode mudar' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END
  $$;
CREATE FUNCTION app.pilot_child_closed_guard()
  RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
  DECLARE
    v_plan uuid;
  BEGIN
    IF TG_OP = 'DELETE' THEN v_plan := OLD."planId"; ELSE v_plan := NEW."planId"; END IF;
    IF EXISTS (SELECT 1 FROM public."PilotPlan" p WHERE p."id" = v_plan AND p."status" = 'CLOSED') THEN
      RAISE EXCEPTION 'piloto encerrado não pode mudar' USING ERRCODE = '55000';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END
  $$;
REVOKE EXECUTE ON FUNCTION app.pilot_plan_closed_guard(), app.pilot_child_closed_guard() FROM PUBLIC;
CREATE TRIGGER pilot_plan_closed_guard BEFORE UPDATE ON "PilotPlan" FOR EACH ROW EXECUTE FUNCTION app.pilot_plan_closed_guard();
-- Só INSERT: DELETE em cascata (apagar o workspace) precisa passar; a API já impede remover custo de piloto encerrado.
CREATE TRIGGER pilot_cost_closed_guard BEFORE INSERT ON "PilotCost" FOR EACH ROW EXECUTE FUNCTION app.pilot_child_closed_guard();
CREATE TRIGGER pilot_gate_closed_guard BEFORE INSERT OR UPDATE ON "PilotGateCheck" FOR EACH ROW EXECUTE FUNCTION app.pilot_child_closed_guard();

-- Apagar o workspace remove também supressões, templates e pilotos (antes ficavam órfãos);
-- mensagens referenciam a versão do template com NO ACTION para a cascata do workspace passar.
-- Remove registros já órfãos (de workspaces apagados) antes de criar as chaves.
DELETE FROM "Suppression" s WHERE NOT EXISTS (SELECT 1 FROM "Organization" o WHERE o."id" = s."organizationId");
DELETE FROM "MessageTemplate" t WHERE NOT EXISTS (SELECT 1 FROM "Organization" o WHERE o."id" = t."organizationId")
  AND NOT EXISTS (SELECT 1 FROM "Message" m JOIN "MessageTemplateVersion" v ON v."id" = m."templateVersionId" WHERE v."templateId" = t."id");
ALTER TABLE "Message" DROP CONSTRAINT "Message_organizationId_templateVersionId_fkey";
ALTER TABLE "Suppression" ADD CONSTRAINT "Suppression_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MessageTemplate" ADD CONSTRAINT "MessageTemplate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Message" ADD CONSTRAINT "Message_organizationId_templateVersionId_fkey" FOREIGN KEY ("organizationId", "templateVersionId") REFERENCES "MessageTemplateVersion"("organizationId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "PilotPlan" ADD CONSTRAINT "PilotPlan_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
