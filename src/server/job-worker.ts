import "server-only";

import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/types/database";
import { searchWikidata, WikidataError } from "@/features/discovery/wikidata";
import { retryDelaySeconds } from "@/features/jobs/retry";

const claimSchema = z.object({
  workspace: z.uuid(),
  id: z.uuid(),
  token: z.uuid(),
  kind: z.string(),
  checkpoint: z.number().int().nonnegative(),
  progress: z
    .object({ cursor: z.number().int().nonnegative().nullish() })
    .nullable(),
  attempt: z.number().int().positive(),
});

const criteriaSchema = z.object({
  query: z.string(),
  market: z.object({
    country: z.string().regex(/^[A-Z]{2}$/),
    city: z.string().optional(),
    region: z.string().optional(),
    industries: z.array(z.string()).optional(),
    include: z.array(z.string()).optional(),
    exclude: z.array(z.string()).optional(),
    radius: z
      .number()
      .nullish()
      .transform((value) => value ?? undefined),
    limit: z.number().int().positive(),
  }),
  exclusions: z.array(z.object({ kind: z.string(), value: z.string() })),
});
const discoveryContext = z.object({
  criteria: criteriaSchema,
  remaining: z.number().int().nonnegative(),
});

export async function runJobTick(url: string, secret: string) {
  // A separate service client is used only for the worker RPCs.
  const db = createClient<Database>(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          signal: AbortSignal.any([
            AbortSignal.timeout(3_000),
            ...(init?.signal ? [init.signal] : []),
          ]),
        }),
    },
  });
  const { data: scheduled, error: scheduleError } = await db.rpc(
    "dispatch_job_schedules",
    {},
  );
  if (scheduleError) throw new Error("schedule_dispatch_failed");
  const { error: expiryError } = await db.rpc("purge_expired_discovery", {});
  if (expiryError) throw new Error("discovery_housekeeping_failed");
  let steps = 0;
  const deadline = Date.now() + 10_000;
  for (let i = 0; i < 4 && Date.now() < deadline; i++) {
    const { data, error } = await db.rpc("claim_job_with_scoring", {});
    if (error) throw new Error("outbox_claim_failed");
    if (data === null) break;
    if (data && typeof data === "object" && "recovered" in data) continue;
    const job = claimSchema.parse(data);
    if (job.kind === "lead_score") {
      const {data: finished, error: scoringError} = await db.rpc("complete_lead_score", {
        target: job.workspace, job: job.id, token: job.token,
      });
      if (scoringError) throw new Error("scoring_commit_failed");
      if (finished) steps++;
      continue;
    }
    if (job.kind === "discovery") {
      const lease = { target: job.workspace, job: job.id, token: job.token };
      const { data: context, error: contextError } = await db.rpc(
        "discovery_context",
        lease,
      );
      if (contextError) throw new Error("discovery_context_failed");
      if (context === null) continue;
      const parsed = discoveryContext.safeParse(context);
      let outcome: "timeout" | "temporary" | "rate_limited" | "unsupported" =
        "unsupported";
      let delay = 0;
      let page;
      if (parsed.success) {
        try {
          page = await searchWikidata(
            parsed.data.criteria,
            job.progress?.cursor ?? null,
            AbortSignal.timeout(7_000),
          );
        } catch (error) {
          if (error instanceof WikidataError) {
            outcome = error.category;
            delay = retryDelaySeconds(job.attempt, error.retryAfter);
          }
        }
      }
      const finished = page
        ? await db.rpc("commit_discovery_page", {
            ...lease,
            results: page.items,
            next_cursor: page.nextCursor ?? undefined,
          })
        : await db.rpc("finish_job", {
            ...lease,
            outcome,
            delay_seconds: delay,
          });
      if (finished.error) throw new Error("discovery_commit_failed");
      if (finished.data) steps++;
      console.info("discovery_step", {
        jobId: job.id,
        attempt: job.attempt,
        result: finished.data ? (page ? "saved" : outcome) : "lease_lost",
      });
      break;
    }
    const outcome =
      job.kind === "diagnostic"
        ? job.checkpoint === 0
          ? "checkpoint"
          : "success"
        : "unsupported";
    const { data: finished, error: finishError } = await db.rpc("finish_job", {
      target: job.workspace,
      job: job.id,
      token: job.token,
      outcome,
      delay_seconds: retryDelaySeconds(job.attempt),
      progress:
        outcome === "checkpoint" ? { step: "queue-persisted" } : undefined,
    });
    if (finishError) throw new Error("job_result_failed");
    if (finished) steps++;
    console.info("job_step", {
      jobId: job.id,
      attempt: job.attempt,
      result: finished ? outcome : "lease_lost",
    });
  }
  return { scheduled, steps };
}
