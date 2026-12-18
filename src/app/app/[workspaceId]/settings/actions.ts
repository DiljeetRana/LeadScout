"use server";

import { revalidatePath } from "next/cache";
import { assertOrigin } from "@/server/security";
import { requireWorkspace } from "@/server/session";
import { isUuid, validateSettings, type SettingsState } from "@/features/settings/fields";

export async function saveSettings(_: SettingsState, form: FormData): Promise<SettingsState> {
  const workspace = String(form.get("workspace") ?? "");
  const item = String(form.get("item") ?? "");
  const parsed = validateSettings(String(form.get("op")), form);
  if (!parsed || !isUuid(workspace) || (item && !isUuid(item))) return { message: "Invalid settings request." };
  try {
    await assertOrigin();
    const { client } = await requireWorkspace(workspace, "manage");
    if (Object.keys(parsed.errors).length) return { errors: parsed.errors, message: "Review the highlighted fields." };
    const { error } = await client.rpc("save_workspace_settings", {
      workspace, operation: parsed.op, payload: parsed.values, item: item || undefined,
    });
    if (error) return { message: "Could not save. Check the settings and try again." };
    revalidatePath("/app/" + workspace + "/settings");
    return { saved: true, message: "Saved." };
  } catch {
    return { message: "Check your session and workspace permissions, then try again." };
  }
}
