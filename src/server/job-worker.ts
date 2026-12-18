import "server-only";

import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/types/database";
import { retryDelaySeconds } from "@/features/jobs/retry";

const claimSchema = z.object({
  workspace: z.uuid(),
  id: z.uuid(),
  token: z.uuid(),
  kind: z.string(),
  checkpoint: z.number().int().nonnegative(),
  progress: z.object({ step: z.string() }).nullable(),
  attempt: z.number().int().positive(),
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
  let steps = 0;
  const deadline = Date.now() + 10_000;
  for (let i = 0; i < 4 && Date.now() < deadline; i++) {
    const { data, error } = await db.rpc("claim_job", {});
    if (error) throw new Error("outbox_claim_failed");
    if (data === null) break;
    if (data && typeof data === "object" && "recovered" in data) continue;
    const job = claimSchema.parse(data);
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
