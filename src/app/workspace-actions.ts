"use server";
import { randomBytes, createHash } from "node:crypto";
import { redirect, unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertOrigin } from "@/server/security";
import { requireUser, requireWorkspace } from "@/server/session";
import {
  emailSchema,
  uuidSchema,
  roleSchema,
  trustedOrigin,
} from "@/lib/auth/validation";
import type { ActionState } from "@/components/action-form";
const nameSchema = z.string().trim().min(2).max(100);
export async function workspaceMutation(
  _: ActionState,
  form: FormData,
): Promise<ActionState> {
  let destination: string | undefined;
  try {
    await assertOrigin();
    const op = z
      .enum([
        "create",
        "profile",
        "update",
        "invite",
        "accept",
        "revoke",
        "role",
        "remove",
        "transfer",
      ])
      .parse(form.get("op"));
    if (op === "create") {
      const { client } = await requireUser("/onboarding");
      const { data, error } = await client.rpc("create_workspace", {
        workspace_name: nameSchema.parse(form.get("name")),
      });
      if (error) throw new Error(error.message);
      destination = "/app/" + data;
    } else if (op === "profile") {
      const { client } = await requireUser("/account");
      const { error } = await client.rpc("save_profile", {
        new_name: z.string().trim().max(100).parse(form.get("name")),
      });
      if (error) throw new Error(error.message);
      revalidatePath("/account");
      return { success: "Profile updated." };
    } else if (op === "accept") {
      const secret = z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .parse(form.get("token"));
      const { client } = await requireUser("/invites/accept?token=" + secret);
      const { data, error } = await client.rpc("accept_invitation", { secret });
      if (error)
        throw new Error(
          "This invitation is unavailable, expired, already used, or intended for another email address.",
        );
      destination = "/app/" + data;
    } else {
      const target = uuidSchema.parse(form.get("workspace"));
      const actor = await requireUser();
      const permission =
        op === "transfer"
          ? "ownership"
          : op === "remove" && form.get("member") === actor.user.id
            ? "read"
            : "manage";
      const { client, user } = await requireWorkspace(target, permission);
      // RPCs independently enforce membership and role, including removal of self.
      if (op === "update") {
        const { error } = await client.rpc("update_workspace", {
          target,
          new_name: nameSchema.parse(form.get("name")),
          new_timezone: z.string().min(1).max(100).parse(form.get("timezone")),
        });
        if (error) throw new Error(error.message);
      } else if (op === "invite") {
        const secret = randomBytes(32).toString("hex"),
          secret_hash = createHash("sha256").update(secret).digest("hex");
        const { error } = await client.rpc("issue_invitation", {
          target,
          recipient: emailSchema.parse(form.get("email")),
          invited_role: roleSchema.parse(form.get("role")),
          secret_hash,
        });
        if (error) throw new Error(error.message);
        revalidatePath("/app/" + target);
        return {
          success:
            "Invitation created. Share this link privately with the intended recipient. It expires in 7 days.",
          link:
            trustedOrigin(process.env.NEXT_PUBLIC_APP_URL) +
            "/invites/accept?token=" +
            secret,
        };
      } else if (op === "revoke") {
        const { error } = await client.rpc("revoke_invitation", {
          target,
          invitation_id: uuidSchema.parse(form.get("invitation")),
        });
        if (error) throw new Error(error.message);
      } else if (op === "role") {
        const { error } = await client.rpc("change_member_role", {
          target,
          member_id: uuidSchema.parse(form.get("member")),
          new_role: roleSchema.parse(form.get("role")),
        });
        if (error) throw new Error(error.message);
      } else if (op === "remove") {
        const member = uuidSchema.parse(form.get("member"));
        const { error } = await client.rpc("remove_member", {
          target,
          member_id: member,
        });
        if (error) throw new Error(error.message);
        if (member === user.id) destination = "/app";
      } else if (op === "transfer") {
        if (form.get("confirmation") !== "TRANSFER")
          throw new Error("Type TRANSFER to confirm the ownership change.");
        const { error } = await client.rpc("transfer_workspace", {
          target,
          new_owner: uuidSchema.parse(form.get("member")),
        });
        if (error) throw new Error(error.message);
      }
      revalidatePath("/app/" + target);
    }
  } catch (e) {
    unstable_rethrow(e);
    return {
      error:
        e instanceof z.ZodError
          ? "Check the entered values and try again."
          : e instanceof Error
            ? e.message
            : "The change could not be saved.",
    };
  }
  if (destination) redirect(destination);
  return { success: "Changes saved." };
}
