export {
  SCORE_FACTOR_WEIGHTS,
  SCORE_METHODOLOGY_VERSION,
  computeServiceScore,
  type ScoreClass,
  type ScoreFactor,
  type ScoreFactors,
  type ServiceScore,
} from "./scoring.js";
export {
  NICHES,
  NICHE_CATALOG_VERSION,
  NICHE_CODES,
  SERVICE_CATALOG_VERSION,
  SERVICE_CODES,
  SERVICE_LABELS,
  canManageProfiles,
  normalizeSearchText,
  type NicheCode,
  type OsmTag,
  type ServiceCode,
} from "./catalog.js";
export {
  normalizeBrazilianPhone,
  normalizeCnpj,
  normalizeCompanyName,
  normalizeEmail,
  normalizeWebsite,
  type NormalizedWebsite,
} from "./normalize.js";
export {
  ROLES,
  canImportData,
  canManageMembers,
  canWrite,
  decideAddMember,
  decideChangeRole,
  decideRemoveMember,
  type MemberRemoval,
  type MembershipDecision,
  type RoleChange,
  type WorkspaceRole,
} from "./rbac.js";
export {
  AUDIT_METHODOLOGY_VERSION,
  EVIDENCE_STATUSES,
  SIGNAL_CODES,
  SIGNAL_LABELS,
  STRUCTURAL_SIGNAL_TTL_DAYS,
  readSignal,
  type EvidenceStatus,
  type SignalCode,
  type SignalReading,
} from "./signals.js";
