export const auditVersion = "website-audit-v1";
export type Finding = {
  code: string;
  severity: "info" | "low" | "medium" | "high";
  confidence: "observed" | "heuristic";
  url: string;
  observed: string;
  fix: string;
  service: string;
};
export type AuditObservation = {
  state: "observed" | "partial" | "inconclusive" | "unavailable";
  summary: string;
  facts: Record<string, string | number | boolean | null>;
  findings: Finding[];
};
