import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  authorizeWorkspace,
  type Permission,
  type Role,
} from "@/lib/auth/authorization";
import { safeNext, uuidSchema } from "@/lib/auth/validation";
import { getSupabaseStatus } from "@/lib/config";
export async function requireUser(next = "/app") {
  if (getSupabaseStatus(process.env) !== "configured")
    redirect("/setup?auth=missing");
  const client = await createClient();
  const {
    data: { user },
    error,
  } = await client.auth.getUser();
  if (error || !user || !user.email_confirmed_at)
    redirect("/login?next=" + encodeURIComponent(safeNext(next)));
  return { client, user };
}
export async function requireWorkspace(
  id: string,
  permission: Permission = "read",
) {
  uuidSchema.parse(id);
  const { client, user } = await requireUser("/app/" + id);
  const membership = await authorizeWorkspace(
    user.id,
    id,
    permission,
    async (userId, workspaceId) => {
      const { data, error } = await client
        .from("memberships")
        .select("role")
        .eq("workspace_id", workspaceId)
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw new Error("Could not verify workspace access.");
      return data ? { role: data.role as Role } : null;
    },
  );
  return { client, user, role: membership.role };
}
