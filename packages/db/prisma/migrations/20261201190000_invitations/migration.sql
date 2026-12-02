-- CreateTable
CREATE TABLE "Invitation" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "invitedBy" UUID NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "acceptedBy" UUID,
    "revokedAt" TIMESTAMP(3),
    "revokedBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invitation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Invitation_tokenHash_key" ON "Invitation"("tokenHash");

-- CreateIndex
CREATE INDEX "Invitation_organizationId_createdAt_idx" ON "Invitation"("organizationId", "createdAt");

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- =====================================================================
-- E19: convites por e-mail (escrito à mão, ADR-014)
-- =====================================================================

-- Só o hash do token (sha256 hex); o token aparece uma única vez na resposta da criação.
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_hash_format" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$');
-- E-mail já normalizado (minúsculas, sem espaços) pela API; o aceite compara exatamente.
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_email_normalized" CHECK (
  "email" = lower(btrim("email")) AND length("email") BETWEEN 3 AND 254 AND position('@' IN "email") > 1
);
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_expiry_valid" CHECK (
  "expiresAt" > "createdAt" AND "expiresAt" <= "createdAt" + interval '30 days'
);
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_final_state" CHECK (
  NOT ("acceptedAt" IS NOT NULL AND "revokedAt" IS NOT NULL)
  AND (("acceptedAt" IS NULL) = ("acceptedBy" IS NULL))
  AND (("revokedAt" IS NULL) = ("revokedBy" IS NULL))
);

-- No máximo um convite pendente por workspace e e-mail (reenviar = revogar e criar outro).
CREATE UNIQUE INDEX "Invitation_pending_email_key" ON "Invitation"("organizationId", "email")
  WHERE "acceptedAt" IS NULL AND "revokedAt" IS NULL;

-- RLS no formato do ADR-011: só OWNER/ADMIN leem, criam e revogam; ADMIN não convida OWNER
-- (mesma regra de decideAddMember); ninguém apaga pela app; aceite só pela função abaixo.
GRANT SELECT, INSERT ON "Invitation" TO app_user;
GRANT UPDATE ("revokedAt", "revokedBy") ON "Invitation" TO app_user;
ALTER TABLE "Invitation" ENABLE ROW LEVEL SECURITY;

CREATE POLICY invitation_select ON "Invitation" FOR SELECT TO app_user
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])));
CREATE POLICY invitation_insert ON "Invitation" FOR INSERT TO app_user
  WITH CHECK (
    ("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[]))
    AND ("role" <> 'OWNER'::"Role" OR "organizationId" = ANY ((SELECT app.role_org_ids('{OWNER}'::"Role"[]))::uuid[]))
    AND ("invitedBy" = (SELECT app.current_user_id()))
    AND "acceptedAt" IS NULL AND "revokedAt" IS NULL
  );
CREATE POLICY invitation_update ON "Invitation" FOR UPDATE TO app_user
  USING (
    ("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[]))
    AND ("role" <> 'OWNER'::"Role" OR "organizationId" = ANY ((SELECT app.role_org_ids('{OWNER}'::"Role"[]))::uuid[]))
  )
  WITH CHECK (
    ("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[]))
    AND ("role" <> 'OWNER'::"Role" OR "organizationId" = ANY ((SELECT app.role_org_ids('{OWNER}'::"Role"[]))::uuid[]))
    AND ("revokedBy" = (SELECT app.current_user_id()))
  );

-- Prévia pública do convite (sem contexto de usuário): só convites pendentes e no prazo.
-- Inválido, expirado, revogado ou já usado → nenhuma linha (resposta neutra na API).
CREATE FUNCTION app.preview_invitation(p_token_hash text)
  RETURNS TABLE (workspace_name text, email text, role public."Role", expires_at timestamp(3))
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
    SELECT o."name", i."email", i."role", i."expiresAt"
      FROM public."Invitation" i
      JOIN public."Organization" o ON o."id" = i."organizationId"
     WHERE p_token_hash ~ '^[0-9a-f]{64}$'
       AND i."tokenHash" = p_token_hash
       AND i."acceptedAt" IS NULL AND i."revokedAt" IS NULL
       AND i."expiresAt" > now()
  $$;

-- Aceite pelo usuário corrente (app.user_id). p_email vem do JWT já validado pela API, que
-- também confirma no Supabase que o e-mail foi verificado. Uso único (linha travada).
-- outcome: ACCEPTED | ALREADY_MEMBER | NOT_FOUND | EMAIL_MISMATCH
CREATE FUNCTION app.accept_invitation(p_token_hash text, p_email text)
  RETURNS TABLE (outcome text, organization_id uuid, role public."Role")
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
  DECLARE
    v_user uuid := app.current_user_id();
    v_inv public."Invitation"%ROWTYPE;
    v_existing public."Role";
  BEGIN
    IF v_user IS NULL THEN
      RAISE EXCEPTION 'app.user_id não definido' USING ERRCODE = '42501';
    END IF;
    IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
      RETURN QUERY SELECT 'NOT_FOUND'::text, NULL::uuid, NULL::public."Role";
      RETURN;
    END IF;
    SELECT * INTO v_inv FROM public."Invitation" i
     WHERE i."tokenHash" = p_token_hash
       AND i."acceptedAt" IS NULL AND i."revokedAt" IS NULL AND i."expiresAt" > now()
     FOR UPDATE;
    IF NOT FOUND THEN
      RETURN QUERY SELECT 'NOT_FOUND'::text, NULL::uuid, NULL::public."Role";
      RETURN;
    END IF;
    IF p_email IS NULL OR lower(btrim(p_email)) <> v_inv."email" THEN
      RETURN QUERY SELECT 'EMAIL_MISMATCH'::text, NULL::uuid, NULL::public."Role";
      RETURN;
    END IF;

    SELECT m."role" INTO v_existing FROM public."Membership" m
     WHERE m."organizationId" = v_inv."organizationId" AND m."userId" = v_user;
    UPDATE public."Invitation" SET "acceptedAt" = now(), "acceptedBy" = v_user WHERE "id" = v_inv."id";
    IF v_existing IS NOT NULL THEN
      -- Já é membro: o convite é consumido e o papel atual não muda (mudança de papel é outra ação).
      RETURN QUERY SELECT 'ALREADY_MEMBER'::text, v_inv."organizationId", v_existing;
      RETURN;
    END IF;
    INSERT INTO public."Membership" ("organizationId", "userId", "role")
      VALUES (v_inv."organizationId", v_user, v_inv."role");
    RETURN QUERY SELECT 'ACCEPTED'::text, v_inv."organizationId", v_inv."role";
  END
  $$;

REVOKE EXECUTE ON FUNCTION app.preview_invitation(text), app.accept_invitation(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.preview_invitation(text), app.accept_invitation(text, text) TO app_user;
