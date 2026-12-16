/** Planned contracts. Database and authorization are introduced in Phase 1. */
export type WorkspaceRole = "owner" | "admin" | "member" | "viewer";
export type LeadStatus = "new" | "qualified" | "contacted" | "replied" | "meeting" | "won" | "lost" | "suppressed";
export type EvidenceStatus = "observed" | "inferred" | "unknown";
export interface SourceEvidence { sourceUrl: string; observedAt: string; provider: string; status: EvidenceStatus; }
export interface DataRights { mayPersist: boolean; mayExport: boolean; mayUseForOutreach: boolean; expiresAt?: string; policyVersion: string; }
export interface ProviderReference { workspaceId: string; provider: string; externalId: string; evidence: SourceEvidence; rights: DataRights; }
export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";
