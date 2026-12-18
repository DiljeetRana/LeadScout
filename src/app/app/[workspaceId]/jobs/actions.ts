"use server";

import { revalidatePath } from "next/cache";
import { assertOrigin } from "@/server/security";
import { requireWorkspace } from "@/server/session";
import { uuidSchema } from "@/lib/auth/validation";
import type { ActionState } from "@/components/action-form";

export async function manageJob(
  workspace: string,
  operation: "enqueue" | "cancel" | "replay" | "schedule" | "pause",
  requestId: string | undefined,
  jobId: string | undefined,
  _: ActionState,
  form: FormData,
): Promise<ActionState> {
  try {
    await assertOrigin();
    const target = uuidSchema.parse(workspace);
    const { client } = await requireWorkspace(target, "manage");
    const minutes =
      operation === "schedule" ? Number(form.get("minutes")) : undefined;
    if (operation === "schedule" && ![15, 60, 1440].includes(minutes ?? 0))
      return { error: "Choose a supported interval." };
    const { error } = await client.rpc("manage_job", {
      target,
      operation,
      request_id: requestId,
      job: jobId,
      minutes,
    });
    if (error)
      return {
        error:
          "This job change is unavailable. Refresh the monitor and try again.",
      };
    revalidatePath("/app/" + target + "/jobs");
    return { success: "Job monitor updated." };
  } catch {
    return { error: "Check your session and workspace permissions." };
  }
}
