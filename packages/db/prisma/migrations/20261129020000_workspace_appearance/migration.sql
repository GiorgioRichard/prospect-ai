-- CreateTable
CREATE TABLE "WorkspaceAppearance" (
    "organizationId" UUID NOT NULL,
    "lightBackground" TEXT NOT NULL,
    "lightPrimary" TEXT NOT NULL,
    "darkBackground" TEXT NOT NULL,
    "darkPrimary" TEXT NOT NULL,
    "emailHeader" TEXT NOT NULL,
    "emailAccent" TEXT NOT NULL,
    "updatedBy" UUID NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkspaceAppearance_pkey" PRIMARY KEY ("organizationId")
);

-- AddForeignKey
ALTER TABLE "WorkspaceAppearance" ADD CONSTRAINT "WorkspaceAppearance_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- =====================================================================
-- E16: aparência por workspace (escrito à mão, ADR-012)
-- =====================================================================

-- Só #rrggbb em minúsculas: o valor vai para um <style nonce> na web e não pode carregar CSS.
ALTER TABLE "WorkspaceAppearance" ADD CONSTRAINT "WorkspaceAppearance_colors_valid" CHECK (
  "lightBackground" ~ '^#[0-9a-f]{6}$'
  AND "lightPrimary" ~ '^#[0-9a-f]{6}$'
  AND "darkBackground" ~ '^#[0-9a-f]{6}$'
  AND "darkPrimary" ~ '^#[0-9a-f]{6}$'
  AND "emailHeader" ~ '^#[0-9a-f]{6}$'
  AND "emailAccent" ~ '^#[0-9a-f]{6}$'
);

-- RLS no formato do ADR-011: membros leem; OWNER/ADMIN gravam (com autoria); ninguém apaga pela app.
GRANT SELECT, INSERT, UPDATE ON "WorkspaceAppearance" TO app_user;
ALTER TABLE "WorkspaceAppearance" ENABLE ROW LEVEL SECURITY;

CREATE POLICY workspace_appearance_select ON "WorkspaceAppearance" FOR SELECT TO app_user
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
CREATE POLICY workspace_appearance_insert ON "WorkspaceAppearance" FOR INSERT TO app_user
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])) AND ("updatedBy" = (SELECT app.current_user_id()))));
CREATE POLICY workspace_appearance_update ON "WorkspaceAppearance" FOR UPDATE TO app_user
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])))
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])) AND ("updatedBy" = (SELECT app.current_user_id()))));
