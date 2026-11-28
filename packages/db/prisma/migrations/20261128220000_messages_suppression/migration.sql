-- AlterTable
ALTER TABLE "Suppression" ADD COLUMN     "createdBy" UUID,
ADD COLUMN     "reason" TEXT NOT NULL DEFAULT 'OPT_OUT_REQUEST';

-- CreateTable
CREATE TABLE "MessageTemplate" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "currentVersion" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMP(3),
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MessageTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MessageTemplateVersion" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "templateId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MessageTemplateVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Message" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "templateVersionId" UUID NOT NULL,
    "channel" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "confirmedBy" UUID,
    "confirmedAt" TIMESTAMP(3),
    "confirmKey" TEXT,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FollowUp" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "messageId" UUID,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "note" TEXT,
    "cancelReason" TEXT,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "FollowUp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MessageTemplate_organizationId_id_key" ON "MessageTemplate"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MessageTemplate_organizationId_name_key" ON "MessageTemplate"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "MessageTemplateVersion_organizationId_id_key" ON "MessageTemplateVersion"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MessageTemplateVersion_templateId_version_key" ON "MessageTemplateVersion"("templateId", "version");

-- CreateIndex
CREATE INDEX "Message_organizationId_status_createdAt_idx" ON "Message"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Message_organizationId_leadId_createdAt_idx" ON "Message"("organizationId", "leadId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Message_organizationId_id_key" ON "Message"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Message_organizationId_confirmKey_key" ON "Message"("organizationId", "confirmKey");

-- CreateIndex
CREATE INDEX "FollowUp_organizationId_status_dueAt_idx" ON "FollowUp"("organizationId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "FollowUp_organizationId_leadId_idx" ON "FollowUp"("organizationId", "leadId");

-- AddForeignKey
ALTER TABLE "MessageTemplateVersion" ADD CONSTRAINT "MessageTemplateVersion_organizationId_templateId_fkey" FOREIGN KEY ("organizationId", "templateId") REFERENCES "MessageTemplate"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_organizationId_leadId_fkey" FOREIGN KEY ("organizationId", "leadId") REFERENCES "Lead"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_organizationId_templateVersionId_fkey" FOREIGN KEY ("organizationId", "templateVersionId") REFERENCES "MessageTemplateVersion"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_organizationId_leadId_fkey" FOREIGN KEY ("organizationId", "leadId") REFERENCES "Lead"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_organizationId_messageId_fkey" FOREIGN KEY ("organizationId", "messageId") REFERENCES "Message"("organizationId", "id") ON DELETE SET NULL ("messageId") ON UPDATE CASCADE;


-- =====================================================================
-- E09: supressão, mensagens e follow-ups (escrito à mão)
-- =====================================================================

ALTER TABLE "Suppression" ADD CONSTRAINT "Suppression_channel_valid" CHECK ("channel" IN ('EMAIL', 'PHONE'));
ALTER TABLE "Suppression" ADD CONSTRAINT "Suppression_reason_valid" CHECK ("reason" IN ('OPT_OUT_REQUEST', 'LEGAL_REQUEST', 'WRONG_CONTACT', 'OTHER'));
ALTER TABLE "Suppression" ADD CONSTRAINT "Suppression_hash_format" CHECK ("contactHash" ~ '^[0-9a-f]{64}$');
-- Sem remoção no piloto (ADR-009): só leitura e inclusão, sempre em nome de quem está logado.
REVOKE UPDATE, DELETE ON "Suppression" FROM app_user;
DROP POLICY suppression_delete ON "Suppression";
DROP POLICY suppression_insert ON "Suppression";
CREATE POLICY suppression_insert ON "Suppression" FOR INSERT TO app_user
  WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}') AND "createdBy" = app.current_user_id());

ALTER TABLE "MessageTemplate" ADD CONSTRAINT "MessageTemplate_channel_valid" CHECK ("channel" IN ('EMAIL', 'WHATSAPP'));
ALTER TABLE "MessageTemplate" ADD CONSTRAINT "MessageTemplate_name_length" CHECK (length(btrim("name")) BETWEEN 1 AND 100);
ALTER TABLE "MessageTemplateVersion" ADD CONSTRAINT "MessageTemplateVersion_lengths" CHECK (
  "version" >= 1 AND length("body") BETWEEN 1 AND 4000 AND ("subject" IS NULL OR length("subject") <= 200)
);
ALTER TABLE "Message" ADD CONSTRAINT "Message_channel_valid" CHECK ("channel" IN ('EMAIL', 'WHATSAPP'));
ALTER TABLE "Message" ADD CONSTRAINT "Message_status_valid" CHECK ("status" IN ('DRAFT', 'SENT', 'DISCARDED'));
ALTER TABLE "Message" ADD CONSTRAINT "Message_sent_consistent" CHECK (
  ("status" = 'SENT') = ("sentAt" IS NOT NULL AND "confirmedBy" IS NOT NULL AND "confirmedAt" IS NOT NULL)
);
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_status_valid" CHECK ("status" IN ('PENDING', 'DONE', 'CANCELED'));
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_note_length" CHECK ("note" IS NULL OR length("note") <= 500);

-- Mensagem: o texto preparado não muda; só DRAFT -> SENT ou DRAFT -> DISCARDED.
CREATE FUNCTION app.message_guard_update()
  RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
  BEGIN
    IF NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
       OR NEW."templateVersionId" IS DISTINCT FROM OLD."templateVersionId"
       OR NEW."channel" IS DISTINCT FROM OLD."channel"
       OR NEW."recipient" IS DISTINCT FROM OLD."recipient"
       OR NEW."subject" IS DISTINCT FROM OLD."subject"
       OR NEW."body" IS DISTINCT FROM OLD."body"
       OR NEW."createdBy" IS DISTINCT FROM OLD."createdBy"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
      RAISE EXCEPTION 'o texto preparado de uma mensagem não pode ser alterado' USING ERRCODE = '55000';
    END IF;
    IF NEW."status" IS DISTINCT FROM OLD."status" AND OLD."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'mensagem já % não pode mudar de estado', OLD."status" USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END
  $$;
REVOKE EXECUTE ON FUNCTION app.message_guard_update() FROM PUBLIC;
CREATE TRIGGER message_guard_update BEFORE UPDATE ON "Message" FOR EACH ROW EXECUTE FUNCTION app.message_guard_update();

-- RLS. Templates: membros leem; OWNER/ADMIN gerenciam. Versões: só acréscimo.
GRANT SELECT, INSERT, UPDATE ON "MessageTemplate" TO app_user;
GRANT SELECT, INSERT ON "MessageTemplateVersion" TO app_user;
GRANT SELECT, INSERT, UPDATE ON "Message", "FollowUp" TO app_user;
ALTER TABLE "MessageTemplate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MessageTemplateVersion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Message" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FollowUp" ENABLE ROW LEVEL SECURITY;

CREATE POLICY template_select ON "MessageTemplate" FOR SELECT TO app_user USING (app.is_member("organizationId"));
CREATE POLICY template_insert ON "MessageTemplate" FOR INSERT TO app_user WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN}'));
CREATE POLICY template_update ON "MessageTemplate" FOR UPDATE TO app_user
  USING (app.has_role("organizationId", '{OWNER,ADMIN}')) WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN}'));
CREATE POLICY template_version_select ON "MessageTemplateVersion" FOR SELECT TO app_user USING (app.is_member("organizationId"));
CREATE POLICY template_version_insert ON "MessageTemplateVersion" FOR INSERT TO app_user
  WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN}') AND "createdBy" = app.current_user_id());

CREATE POLICY message_select ON "Message" FOR SELECT TO app_user USING (app.is_member("organizationId"));
CREATE POLICY message_insert ON "Message" FOR INSERT TO app_user
  WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}') AND "createdBy" = app.current_user_id());
CREATE POLICY message_update ON "Message" FOR UPDATE TO app_user
  USING (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}')) WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}'));

CREATE POLICY follow_up_select ON "FollowUp" FOR SELECT TO app_user USING (app.is_member("organizationId"));
CREATE POLICY follow_up_insert ON "FollowUp" FOR INSERT TO app_user
  WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}') AND "createdBy" = app.current_user_id());
CREATE POLICY follow_up_update ON "FollowUp" FOR UPDATE TO app_user
  USING (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}')) WITH CHECK (app.has_role("organizationId", '{OWNER,ADMIN,MEMBER}'));

-- Eventos do lead ligados a mensagens e opt-out.
ALTER TABLE "LeadEvent" DROP CONSTRAINT "LeadEvent_type_valid";
ALTER TABLE "LeadEvent" ADD CONSTRAINT "LeadEvent_type_valid" CHECK ("type" IN ('STAGE_CHANGED', 'NOTE', 'LEAD_MERGED', 'MESSAGE_SENT', 'OPT_OUT'));
