import { z } from "zod";

export const componentLabels = ["Industry fit", "Geographic fit", "Service opportunity", "Contactability", "Freshness"];
export const scoreFilters = [
  ["priority", "Priority"], ["qualified", "Qualified"], ["review", "Needs review"],
  ["disqualified", "Disqualified"], ["unreviewed", "Unreviewed"], ["mine", "Assigned to me"],
  ["ready", "Outreach review ready"], ["audited", "Audited"], ["contactable", "Contactable"],
  ["discovered", "Discovered"], ["all", "All eligible"],
] as const;
export const countLabels = [
  ["eligible", "Eligible"], ["discovered", "Discovered"], ["qualified", "Qualified"],
  ["audited", "Audited"], ["contactable", "Contactable"], ["ready", "Outreach review ready"],
] as const;
const nullableScore = z.number().nullable();
export const ranksSchema = z.record(z.uuid(), z.object({
  score: nullableScore, confidence: nullableScore, qualification: z.string(),
}));
export const dashboardSchema = z.object({
  counts: z.object({ eligible: z.number(), discovered: z.number(), qualified: z.number(),
    audited: z.number(), contactable: z.number(), ready: z.number() }),
  total: z.number(),
  rows: z.array(z.object({id: z.uuid(), name: z.string(), score: nullableScore,
    confidence: nullableScore, qualification: z.string(), config_version: nullableScore})),
  tasks: z.array(z.object({id: z.uuid(), lead_id: z.uuid(), name: z.string(), body: z.string()})),
});
export const detailSchema = z.discriminatedUnion("eligible", [
  z.object({eligible: z.literal(false)}),
  z.object({
    eligible: z.literal(true),
    activeVersion: z.number().nullable(),
    job: z.object({id: z.uuid(), state: z.string()}).nullable(),
    history: z.array(z.object({
      job_id: z.uuid(), config_version: z.number(), score: nullableScore,
      confidence: z.number(), suggested_qualification: z.string(),
      components: z.array(nullableScore).length(5), weights: z.array(z.number()).length(5),
      threshold: z.number(), minimum_confidence: z.number(),
      valid_until: z.string(), created_at: z.string(),
      evidence: z.object({audit: z.uuid().nullable(), auditObservedAt: z.string().nullable(),
        csvObservedAt: z.string().nullable()}),
      recommendations: z.object({action: z.string(), matches: z.array(z.object({
        audit: z.uuid(), finding: z.string(), service: z.string(), caseStudy: z.string().nullable(),
      }))}),
    })),
    decisions: z.array(z.object({id: z.uuid(), decision: z.string(), reason: z.string(),
      reviewed_for_outreach: z.boolean(), created_at: z.string()})),
  }),
]);
export const dateLabel = (value: string) => new Date(value).toISOString().slice(0, 10);
