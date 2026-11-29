-- =====================================================================
-- ADR-011 (complementa o ADR-006): policies RLS calculadas uma vez por consulta.
-- Escrito à mão; revisar com cuidado.
--
-- Antes: cada policy chamava app.is_member(org) / app.has_role(org, roles) — funções
-- SECURITY DEFINER que o planejador não embute — uma vez POR LINHA (~40 µs cada; 5.000 leads
-- = ~200 ms só de policy). Agora a policy compara a coluna com a lista de workspaces do
-- usuário, obtida num subselect escalar `(SELECT app.member_org_ids())::uuid[]` que o PostgreSQL
-- executa uma única vez por consulta (InitPlan). A regra é a mesma: mesma tabela
-- (Membership), mesmo usuário (app.current_user_id()), mesmos papéis por comando.
-- Sem app.user_id as funções devolvem lista vazia: nenhuma linha passa (falha fechada).
-- app.is_member / app.has_role continuam existindo (usadas por funções e pelo domínio).
-- =====================================================================

-- Workspaces de que o usuário corrente é membro (qualquer papel).
CREATE FUNCTION app.member_org_ids() RETURNS uuid[]
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
    SELECT coalesce(array_agg(m."organizationId"), '{}'::uuid[])
      FROM public."Membership" m
     WHERE m."userId" = app.current_user_id()
  $$;

-- Workspaces em que o usuário corrente tem um dos papéis informados.
CREATE FUNCTION app.role_org_ids(roles public."Role"[]) RETURNS uuid[]
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
    SELECT coalesce(array_agg(m."organizationId"), '{}'::uuid[])
      FROM public."Membership" m
     WHERE m."userId" = app.current_user_id()
       AND m."role" = ANY (roles)
  $$;

REVOKE EXECUTE ON FUNCTION app.member_org_ids(), app.role_org_ids(public."Role"[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.member_org_ids(), app.role_org_ids(public."Role"[]) TO app_user;

-- Mesma regra de cada policy, trocando a chamada por linha pela lista calculada uma vez.
-- (SELECT app.current_user_id()) também vira InitPlan.
ALTER POLICY commercial_profile_delete ON "CommercialProfile"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])));
ALTER POLICY commercial_profile_insert ON "CommercialProfile"
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])));
ALTER POLICY commercial_profile_select ON "CommercialProfile"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY commercial_profile_update ON "CommercialProfile"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])))
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])));
ALTER POLICY diagnostic_insert ON "Diagnostic"
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])) AND ("createdBy" = (SELECT app.current_user_id()))));
ALTER POLICY diagnostic_select ON "Diagnostic"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY diagnostic_update ON "Diagnostic"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])))
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])));
ALTER POLICY diagnostic_share_insert ON "DiagnosticShare"
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])) AND ("createdBy" = (SELECT app.current_user_id())) AND ("revokedAt" IS NULL)));
ALTER POLICY diagnostic_share_select ON "DiagnosticShare"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY diagnostic_share_update ON "DiagnosticShare"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])))
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])) AND ("revokedBy" = (SELECT app.current_user_id()))));
ALTER POLICY diagnostic_version_insert ON "DiagnosticVersion"
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])) AND ("createdBy" = (SELECT app.current_user_id())) AND (status = 'PENDING'::text)));
ALTER POLICY diagnostic_version_select ON "DiagnosticVersion"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY diagnostic_version_update ON "DiagnosticVersion"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])))
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])));
ALTER POLICY evidence_delete ON "Evidence"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])));
ALTER POLICY evidence_insert ON "Evidence"
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])));
ALTER POLICY evidence_select ON "Evidence"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY evidence_update ON "Evidence"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])))
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])));
ALTER POLICY evidence_review_insert ON "EvidenceReview"
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])) AND (((reason = 'HUMAN'::text) AND ("reviewerId" = (SELECT app.current_user_id()))) OR ((reason = 'CONFLICT'::text) AND ("reviewerId" IS NULL)))));
ALTER POLICY evidence_review_select ON "EvidenceReview"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY follow_up_insert ON "FollowUp"
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])) AND ("createdBy" = (SELECT app.current_user_id()))));
ALTER POLICY follow_up_select ON "FollowUp"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY follow_up_update ON "FollowUp"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])))
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])));
ALTER POLICY job_insert ON "Job"
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])) AND ("createdBy" = (SELECT app.current_user_id()))));
ALTER POLICY job_select ON "Job"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY job_update ON "Job"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])))
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])));
ALTER POLICY lead_delete ON "Lead"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])));
ALTER POLICY lead_insert ON "Lead"
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])));
ALTER POLICY lead_select ON "Lead"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY lead_update ON "Lead"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])))
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])));
ALTER POLICY lead_duplicate_delete ON "LeadDuplicateCandidate"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])));
ALTER POLICY lead_duplicate_insert ON "LeadDuplicateCandidate"
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])));
ALTER POLICY lead_duplicate_select ON "LeadDuplicateCandidate"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY lead_duplicate_update ON "LeadDuplicateCandidate"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])))
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])));
ALTER POLICY lead_event_insert ON "LeadEvent"
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])) AND ("actorId" = (SELECT app.current_user_id()))));
ALTER POLICY lead_event_select ON "LeadEvent"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY lead_source_delete ON "LeadSource"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])));
ALTER POLICY lead_source_insert ON "LeadSource"
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])));
ALTER POLICY lead_source_select ON "LeadSource"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY lead_source_update ON "LeadSource"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])))
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])));
ALTER POLICY membership_delete ON "Membership"
  USING ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])) OR ("userId" = (SELECT app.current_user_id()))));
ALTER POLICY membership_insert ON "Membership"
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])));
ALTER POLICY membership_select ON "Membership"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY membership_update ON "Membership"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])))
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])));
ALTER POLICY message_insert ON "Message"
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])) AND ("createdBy" = (SELECT app.current_user_id()))));
ALTER POLICY message_select ON "Message"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY message_update ON "Message"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])))
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])));
ALTER POLICY template_insert ON "MessageTemplate"
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])));
ALTER POLICY template_select ON "MessageTemplate"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY template_update ON "MessageTemplate"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])))
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])));
ALTER POLICY template_version_insert ON "MessageTemplateVersion"
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])) AND ("createdBy" = (SELECT app.current_user_id()))));
ALTER POLICY template_version_select ON "MessageTemplateVersion"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY organization_delete ON "Organization"
  USING ((id = ANY ((SELECT app.role_org_ids('{OWNER}'::"Role"[]))::uuid[])));
ALTER POLICY organization_select ON "Organization"
  USING ((id = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY organization_update ON "Organization"
  USING ((id = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])))
  WITH CHECK ((id = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])));
ALTER POLICY pilot_cost_delete ON "PilotCost"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])));
ALTER POLICY pilot_cost_insert ON "PilotCost"
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])) AND ("createdBy" = (SELECT app.current_user_id()))));
ALTER POLICY pilot_cost_select ON "PilotCost"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY pilot_decision_insert ON "PilotDecision"
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])) AND ("decidedBy" = (SELECT app.current_user_id()))));
ALTER POLICY pilot_decision_select ON "PilotDecision"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY pilot_gate_insert ON "PilotGateCheck"
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])) AND ("checkedBy" = (SELECT app.current_user_id()))));
ALTER POLICY pilot_gate_select ON "PilotGateCheck"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY pilot_gate_update ON "PilotGateCheck"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])))
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])) AND ("checkedBy" = (SELECT app.current_user_id()))));
ALTER POLICY pilot_plan_insert ON "PilotPlan"
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])) AND ("createdBy" = (SELECT app.current_user_id()))));
ALTER POLICY pilot_plan_select ON "PilotPlan"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY pilot_plan_update ON "PilotPlan"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])))
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])));
ALTER POLICY profile_region_delete ON "ProfileRegion"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])));
ALTER POLICY profile_region_insert ON "ProfileRegion"
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN}'::"Role"[]))::uuid[])));
ALTER POLICY profile_region_select ON "ProfileRegion"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY radar_feedback_insert ON "RadarFeedback"
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])) AND ("userId" = (SELECT app.current_user_id()))));
ALTER POLICY radar_feedback_select ON "RadarFeedback"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY radar_feedback_update ON "RadarFeedback"
  USING ((("userId" = (SELECT app.current_user_id())) AND ("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[]))))
  WITH CHECK ((("userId" = (SELECT app.current_user_id())) AND ("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[]))));
ALTER POLICY radar_item_insert ON "RadarItem"
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])));
ALTER POLICY radar_item_select ON "RadarItem"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY radar_run_insert ON "RadarRun"
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])));
ALTER POLICY radar_run_select ON "RadarRun"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));
ALTER POLICY radar_run_update ON "RadarRun"
  USING (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])))
  WITH CHECK (("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])));
ALTER POLICY suppression_insert ON "Suppression"
  WITH CHECK ((("organizationId" = ANY ((SELECT app.role_org_ids('{OWNER,ADMIN,MEMBER}'::"Role"[]))::uuid[])) AND ("createdBy" = (SELECT app.current_user_id()))));
ALTER POLICY suppression_select ON "Suppression"
  USING (("organizationId" = ANY ((SELECT app.member_org_ids())::uuid[])));

-- Listagem padrão de leads (ORDER BY createdAt DESC, id DESC LIMIT n) sem ordenar o workspace inteiro.
CREATE INDEX "Lead_organizationId_createdAt_id_idx" ON "Lead"("organizationId", "createdAt" DESC, "id" DESC);
