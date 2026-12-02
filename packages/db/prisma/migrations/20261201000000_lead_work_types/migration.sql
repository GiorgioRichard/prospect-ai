-- CreateTable
CREATE TABLE "LeadWorkType" (
    "organizationId" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "workType" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "setBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadWorkType_pkey" PRIMARY KEY ("leadId","workType")
);

-- CreateIndex
CREATE INDEX "LeadWorkType_organizationId_workType_leadId_idx" ON "LeadWorkType"("organizationId", "workType", "leadId");

-- AddForeignKey
ALTER TABLE "LeadWorkType" ADD CONSTRAINT "LeadWorkType_organizationId_leadId_fkey" FOREIGN KEY ("organizationId", "leadId") REFERENCES "Lead"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- =====================================================================
-- E18: tipo de trabalho prospectado no lead (escrito à mão)
-- =====================================================================

-- Códigos do catálogo services-v2 (packages/domain/src/catalog.ts) e origem da escolha.
ALTER TABLE "LeadWorkType" ADD CONSTRAINT "LeadWorkType_workType_valid" CHECK ("workType" IN (
  'WEBSITE', 'LANDING_PAGE', 'ECOMMERCE', 'SEO', 'BRANDING', 'SOCIAL_MEDIA', 'PAID_TRAFFIC', 'SYSTEMS', 'MOBILE_APP', 'PRINT', 'OTHER'
));
ALTER TABLE "LeadWorkType" ADD CONSTRAINT "LeadWorkType_origin_valid" CHECK ("origin" IN ('SUGGESTED', 'MANUAL'));

-- RLS no formato do ADR-011: membros leem; OWNER/ADMIN/MEMBER marcam (com a própria autoria) e desmarcam.
-- Sem UPDATE: trocar um tipo é remover e marcar outro, e cada linha guarda quem a criou.
GRANT SELECT, INSERT, DELETE ON "LeadWorkType" TO app_user;
ALTER TABLE "LeadWorkType" ENABLE ROW LEVEL SECURITY;

CREATE POLICY lead_work_type_select ON "LeadWorkType" FOR SELECT TO app_user
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
CREATE POLICY lead_work_type_insert ON "LeadWorkType" FOR INSERT TO app_user
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])) AND ("setBy" = (SELECT app.current_user_id()))));
CREATE POLICY lead_work_type_delete ON "LeadWorkType" FOR DELETE TO app_user
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])));

-- Histórico do lead registra a mudança.
ALTER TABLE "LeadEvent" DROP CONSTRAINT "LeadEvent_type_valid";
ALTER TABLE "LeadEvent" ADD CONSTRAINT "LeadEvent_type_valid" CHECK ("type" IN ('STAGE_CHANGED', 'NOTE', 'LEAD_MERGED', 'MESSAGE_SENT', 'OPT_OUT', 'WORK_TYPES_CHANGED'));

-- Juntar duplicados leva os tipos de trabalho do lead removido.
CREATE OR REPLACE FUNCTION app.merge_leads(p_candidate uuid)
  RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
  DECLARE
    v_user uuid := app.current_user_id();
    c public."LeadDuplicateCandidate";
    k public."Lead";
    r public."Lead";
  BEGIN
    SELECT * INTO c FROM public."LeadDuplicateCandidate" WHERE "id" = p_candidate FOR UPDATE;
    IF NOT FOUND OR v_user IS NULL OR NOT app.has_role(c."organizationId", '{OWNER,ADMIN,MEMBER}') THEN
      RAISE EXCEPTION 'candidata não encontrada' USING ERRCODE = 'P0002';
    END IF;
    IF c."status" <> 'OPEN' THEN
      RAISE EXCEPTION 'candidata já resolvida' USING ERRCODE = '55000';
    END IF;

    SELECT * INTO k FROM public."Lead" WHERE "id" = c."existingLeadId" FOR UPDATE;
    SELECT * INTO r FROM public."Lead" WHERE "id" = c."leadId" FOR UPDATE;

    UPDATE public."Lead" SET
      "niche" = coalesce(k."niche", r."niche"),
      "municipalityId" = coalesce(k."municipalityId", r."municipalityId"),
      "website" = coalesce(k."website", r."website"),
      "domain" = coalesce(k."domain", r."domain"),
      "phone" = coalesce(k."phone", r."phone"),
      "email" = coalesce(k."email", r."email"),
      "street" = coalesce(k."street", r."street"),
      "houseNumber" = coalesce(k."houseNumber", r."houseNumber"),
      "district" = coalesce(k."district", r."district"),
      "postcode" = coalesce(k."postcode", r."postcode"),
      "latitude" = coalesce(k."latitude", r."latitude"),
      "longitude" = coalesce(k."longitude", r."longitude"),
      "cnpj" = coalesce(k."cnpj", r."cnpj"),
      "version" = k."version" + 1,
      "updatedAt" = now()
    WHERE "id" = k."id";

    UPDATE public."LeadSource" SET "leadId" = k."id" WHERE "leadId" = r."id";
    UPDATE public."LeadEvent" SET "leadId" = k."id" WHERE "leadId" = r."id";
    UPDATE public."Evidence" SET "leadId" = k."id" WHERE "leadId" = r."id";
    -- E18: tipos de trabalho do removido passam ao mantido (sem repetir; os do mantido prevalecem).
    INSERT INTO public."LeadWorkType" ("organizationId", "leadId", "workType", "origin", "setBy", "createdAt")
    SELECT w."organizationId", k."id", w."workType", w."origin", w."setBy", w."createdAt"
      FROM public."LeadWorkType" w
     WHERE w."leadId" = r."id"
    ON CONFLICT ("leadId", "workType") DO NOTHING;

    -- Outras candidatas que envolviam o lead removido passam a apontar para o mantido
    -- (descartando as que virariam par repetido ou do lead consigo mesmo).
    DELETE FROM public."LeadDuplicateCandidate" o
     WHERE o."id" <> c."id"
       AND ((o."leadId" = r."id" AND (o."existingLeadId" = k."id" OR EXISTS (
              SELECT 1 FROM public."LeadDuplicateCandidate" x
               WHERE x."organizationId" = o."organizationId" AND x."leadId" = k."id" AND x."existingLeadId" = o."existingLeadId")))
         OR (o."existingLeadId" = r."id" AND (o."leadId" = k."id" OR EXISTS (
              SELECT 1 FROM public."LeadDuplicateCandidate" x
               WHERE x."organizationId" = o."organizationId" AND x."leadId" = o."leadId" AND x."existingLeadId" = k."id"))));
    UPDATE public."LeadDuplicateCandidate" SET "leadId" = k."id" WHERE "leadId" = r."id" AND "id" <> c."id";
    UPDATE public."LeadDuplicateCandidate" SET "existingLeadId" = k."id" WHERE "existingLeadId" = r."id" AND "id" <> c."id";

    INSERT INTO public."LeadEvent" ("id", "organizationId", "leadId", "actorId", "type", "payload")
    VALUES (gen_random_uuid(), k."organizationId", k."id", v_user, 'LEAD_MERGED',
            jsonb_build_object('mergedLeadId', r."id", 'mergedName', r."name", 'reason', c."reason"));

    -- Remove o duplicado (a candidata atual sai junto, por cascata).
    DELETE FROM public."Lead" WHERE "id" = r."id";
    RETURN k."id";
  END
  $$;
