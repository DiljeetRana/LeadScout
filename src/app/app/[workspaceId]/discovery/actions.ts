"use server";

import { revalidatePath } from "next/cache";
import { assertOrigin } from "@/server/security";
import { requireWorkspace } from "@/server/session";
import { uuidSchema } from "@/lib/auth/validation";
import type { ActionState } from "@/components/action-form";

export async function runDiscovery(
  workspace: string,
  operation: "start" | "cancel" | "retry",
  item: string | null,
  requestId: string | undefined,
  _: ActionState,
  form: FormData,
): Promise<ActionState> {
  try {
    await assertOrigin();
    const target = uuidSchema.parse(workspace);
    const searchOrRun = uuidSchema.parse(item ?? form.get("search"));
    const { client } = await requireWorkspace(target, "manage");
    const { error } = await client.rpc("manage_discovery", {
      target,
      operation,
      item: searchOrRun,
      request_id: requestId,
    });
    if (error) {
      if (error.message === "A search term is required")
        return {
          error:
            "Add search terms, an inclusion keyword, or an industry to the saved search first.",
        };
      return {
        error:
          "This discovery action is unavailable. Check the saved search and try again.",
      };
    }
    revalidatePath("/app/" + target + "/discovery");
    return {
      success:
        operation === "cancel"
          ? "Run cancelled."
          : "Run queued. The scheduler will pick it up.",
    };
  } catch {
    return {
      error: "Check your session and workspace permissions, then try again.",
    };
  }
}

function address(value: unknown): string {
  if (typeof value !== "string" || value.length > 500)
    throw new Error("Invalid URL");
  const url = new URL(value.trim());
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    !url.hostname.includes(".")
  )
    throw new Error("Invalid URL");
  return url.href;
}

export async function changeLead(
  workspace: string,
  lead: string,
  operation: "save" | "unsave" | "keep_separate" | "correct_website",
  other: string | undefined,
  _: ActionState,
  form: FormData,
): Promise<ActionState> {
  try {
    await assertOrigin();
    const target = uuidSchema.parse(workspace);
    const id = uuidSchema.parse(lead);
    const { client, role } = await requireWorkspace(target);
    if (role === "viewer")
      return { error: "Your workspace role allows read access only." };
    let websiteUrl: string | undefined, evidence: string | undefined;
    if (operation === "correct_website") {
      try {
        websiteUrl = address(form.get("website"));
        evidence = address(form.get("evidence"));
      } catch {
        return {
          error:
            "Enter complete http or https addresses for the website and its evidence.",
        };
      }
    }
    const { error } = await client.rpc("manage_lead", {
      target,
      lead: id,
      operation,
      website_url: websiteUrl,
      evidence,
      duplicate: other,
    });
    if (error)
      return {
        error: "This lead change is unavailable. Refresh and try again.",
      };
    revalidatePath("/app/" + target + "/discovery");
    return { success: "Lead updated." };
  } catch {
    return {
      error: "Check your session and workspace permissions, then try again.",
    };
  }
}
