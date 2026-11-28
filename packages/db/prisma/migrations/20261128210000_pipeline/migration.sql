-- =====================================================================
-- E08: pipeline comercial (escrito à mão; sem mudança no schema Prisma)
-- =====================================================================

-- Etapas válidas (docs/DESIGN-SYSTEM.md).
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_stage_valid" CHECK ("stage" IN (
  'NEW', 'CONTACTED', 'REPLIED', 'INTERESTED', 'PREVIEW_SENT', 'NEGOTIATING', 'WON', 'LOST'
));
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_version_valid" CHECK ("version" >= 0);

-- Colunas do pipeline: leads por etapa, mais recentes primeiro.
CREATE INDEX "Lead_pipeline_idx" ON "Lead" ("organizationId", "stage", "updatedAt" DESC, "id" DESC);

-- Histórico só de acréscimo: além do RLS (sem policy de UPDATE/DELETE), sem o privilégio.
-- Junção de duplicatas (SECURITY DEFINER) continua movendo eventos para o lead mantido.
REVOKE UPDATE, DELETE ON "LeadEvent" FROM app_user;
ALTER TABLE "LeadEvent" ADD CONSTRAINT "LeadEvent_type_valid" CHECK ("type" IN ('STAGE_CHANGED', 'NOTE', 'LEAD_MERGED'));
-- Evento criado por pessoa sempre em nome de quem está logado.
DROP POLICY lead_event_insert ON "LeadEvent";
CREATE POLICY lead_event_insert ON "LeadEvent" FOR INSERT TO app_user
  WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}') AND "actorId" = app.current_user_id());
