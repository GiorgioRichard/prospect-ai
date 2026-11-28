-- AlterTable
ALTER TABLE "Evidence" ADD COLUMN     "jobId" UUID;

-- CreateIndex
CREATE INDEX "Evidence_organizationId_leadId_signalCode_observedAt_idx" ON "Evidence"("organizationId", "leadId", "signalCode", "observedAt");

-- =====================================================================
-- E05: auditoria de sites (escrito à mão)
-- =====================================================================

ALTER TABLE "Job" DROP CONSTRAINT "Job_type_valid";
ALTER TABLE "Job" ADD CONSTRAINT "Job_type_valid" CHECK ("type" IN ('OSM_SEARCH', 'CSV_IMPORT', 'AUDIT'));

-- Estados de evidência (docs/EVIDENCE.md).
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_status_valid" CHECK ("status" IN (
  'DETECTED', 'PENDING_REVIEW', 'AUTO_VERIFIED', 'HUMAN_VERIFIED', 'REJECTED', 'EXPIRED', 'RESOLVED', 'INCONCLUSIVE'
));
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_expiry_after_observation" CHECK ("expiresAt" IS NULL OR "expiresAt" > "observedAt");
