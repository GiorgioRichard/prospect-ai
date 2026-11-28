-- AlterTable
ALTER TABLE "Job" ADD COLUMN     "input" JSONB,
ADD COLUMN     "report" JSONB;

-- =====================================================================
-- E04b: importação de CSV e junção de duplicatas (escrito à mão)
-- =====================================================================

ALTER TABLE "Job" DROP CONSTRAINT "Job_type_valid";
ALTER TABLE "Job" ADD CONSTRAINT "Job_type_valid" CHECK ("type" IN ('OSM_SEARCH', 'CSV_IMPORT'));

-- claim_job passa a devolver também o "input" (linhas do CSV) ao worker.
DROP FUNCTION app.claim_job(text, int);
CREATE FUNCTION app.claim_job(p_worker text, p_lock_seconds int)
  RETURNS TABLE (id uuid, organization_id uuid, created_by uuid, job_type text, payload jsonb, input jsonb, attempts int)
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
    RETURNING j."id", j."organizationId", j."createdBy", j."type", j."payload", j."input", j."attempts";
  END
  $$;
REVOKE EXECUTE ON FUNCTION app.claim_job(text, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.claim_job(text, int) TO app_user;

-- Junta duas empresas duplicadas numa única transação: mantém o lead mais antigo, preenche
-- campos vazios, move fontes/eventos/evidências, reaponta outras candidatas, registra evento
-- de auditoria e remove o lead duplicado. SECURITY DEFINER porque MEMBER pode juntar, mas a
-- policy de DELETE de Lead exige ADMIN; o papel é verificado aqui.
CREATE FUNCTION app.merge_leads(p_candidate uuid)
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
REVOKE EXECUTE ON FUNCTION app.merge_leads(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.merge_leads(uuid) TO app_user;
