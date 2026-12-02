-- E17: backup e restauração das buscas comerciais (ADR-014). Só amplia listas fechadas; sem tabela nova.

-- Restauração roda como job do worker (ADR-007).
ALTER TABLE "Job" DROP CONSTRAINT "Job_type_valid";
ALTER TABLE "Job" ADD CONSTRAINT "Job_type_valid"
  CHECK ("type" IN ('OSM_SEARCH', 'CSV_IMPORT', 'AUDIT', 'RADAR', 'DIAGNOSTIC', 'BACKUP_RESTORE'));

-- Cada lead restaurado ganha um evento com autor (quem restaurou), origem e job.
ALTER TABLE "LeadEvent" DROP CONSTRAINT "LeadEvent_type_valid";
ALTER TABLE "LeadEvent" ADD CONSTRAINT "LeadEvent_type_valid"
  CHECK ("type" IN ('STAGE_CHANGED', 'NOTE', 'LEAD_MERGED', 'MESSAGE_SENT', 'OPT_OUT', 'BACKUP_RESTORED'));
