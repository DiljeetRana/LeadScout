"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertOrigin } from "@/server/security";
import { requireWorkspace } from "@/server/session";
import { uuidSchema } from "@/lib/auth/validation";
import type { ActionState } from "@/components/action-form";

const integer = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int());
const components = ["industry", "geography", "opportunity", "contactability", "freshness"] as const;
const config = z.object({
  version: integer,
  preset: z.enum(["software", "marketing", "custom"]),
  threshold: integer.pipe(z.number().min(1).max(100)),
  confidence: integer.pipe(z.number().min(1).max(100)),
});
const weight = integer.pipe(z.number().min(0).max(100));
const decision = z.enum(["qualified", "review", "disqualified"]);

export async function saveScoring(workspace: string, _: ActionState, form: FormData): Promise<ActionState> {
  try {
    await assertOrigin();
    const target = uuidSchema.parse(workspace);
    const { client } = await requireWorkspace(target, "manage");
    const input = config.parse(Object.fromEntries(form));
    const weights = input.preset === "custom" ? components.map((name) => weight.parse(form.get(name))) : [];
    if (input.preset === "custom" && weights.reduce((sum, value) => sum + value, 0) !== 100)
      return { error: "Custom weights must total 100." };
    const { error } = await client.rpc("save_score_config", {
      target, expected_version: input.version, template: input.preset, amounts: weights,
      qualification_threshold: input.threshold, confidence_floor: input.confidence,
    });
    if (error) return { error: "Could not save the configuration. Refresh to check its current version." };
    revalidatePath("/app/" + target, "layout");
    return { success: "Configuration version saved. Queue recalculation to update a lead's score." };
  } catch {
    return { error: "Enter whole-number weights and thresholds within the stated ranges." };
  }
}

export async function scoreLead(workspace: string, id: string, operation: "queue" | "run" | "decision" | "permission", _: ActionState, form: FormData): Promise<ActionState> {
  try {
    await assertOrigin();
    const target = uuidSchema.parse(workspace), lead = uuidSchema.parse(id);
    const { client, role } = await requireWorkspace(target);
    if (role === "viewer") return { error: "Your role allows viewing qualification only." };
    if (operation === "queue") {
      const request_id = uuidSchema.parse(form.get("request"));
      const { error } = await client.rpc("queue_lead_score", {target, lead, request_id});
      if (error) return { error: "Could not queue recalculation. Check eligibility and the workspace job queue." };
    }
    if (operation === "run") {
      const job = uuidSchema.parse(form.get("job"));
      const { error, data } = await client.rpc("run_queued_lead_score", {target, lead, job});
      if (error || !data) return { error: "This job is already running or no longer available. Refresh its status." };
    }
    if (operation === "decision") {
      const outcome = decision.parse(form.get("decision"));
      const note = z.string().trim().min(1).max(500).parse(form.get("reason"));
      const outreach_reviewed = form.get("reviewed") === "on";
      if (outreach_reviewed && outcome !== "qualified") return { error: "Choose Qualified to mark the lead ready for outreach review." };
      const { error } = await client.rpc("qualify_lead", {target, lead, outcome, note, outreach_reviewed});
      if (error) return { error: "Could not save the decision for this lead." };
    }
    if (operation === "permission") {
      const { error } = await client.rpc("set_score_data_permission", {target, lead, permitted: form.get("permitted") === "on"});
      if (error) return { error: "An owner or admin can update scoring permission for workspace imports." };
    }
    revalidatePath("/app/" + target, "layout");
    return { success: { queue: "Recalculation queued.", run: "Job processed. See its status and report below.",
      decision: "Decision saved.", permission: "Source permission saved." }[operation] };
  } catch {
    return { error: "Check the form values and your workspace access." };
  }
}
