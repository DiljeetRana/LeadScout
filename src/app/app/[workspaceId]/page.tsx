import Link from "next/link";
export const dynamic = "force-dynamic";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/server/session";
import { can } from "@/lib/auth/authorization";
import { uuidSchema } from "@/lib/auth/validation";
import { WorkspaceShell } from "@/components/workspace-shell";
import { ActionForm, Field } from "@/components/action-form";
import { workspaceMutation } from "@/app/workspace-actions";
function Hidden({ op, id }: { op: string; id: string }) {
  return (
    <>
      <input type="hidden" name="op" value={op} />
      <input type="hidden" name="workspace" value={id} />
    </>
  );
}
const panel = "rounded-xl border border-slate-200 bg-white p-6";
export default async function Workspace({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId: id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  // Access errors are intentionally generic. The error boundary offers a workspace link.
  const { client, user, role } = await requireWorkspace(id);
  const manager = can(role, "manage");
  const [
    { data: workspace, error },
    { data: members, error: memberError },
    { data: prefs },
  ] = await Promise.all([
    client.from("workspaces").select("name").eq("id", id).single(),
    client
      .from("memberships")
      .select("user_id,role,created_at")
      .eq("workspace_id", id)
      .order("created_at"),
    client
      .from("workspace_preferences")
      .select("timezone")
      .eq("workspace_id", id)
      .single(),
  ]);
  if (error || !workspace || memberError)
    throw new Error("Workspace could not be loaded.");
  const { data: profiles } = await client
    .from("profiles")
    .select("id,display_name")
    .in("id", members?.map((m) => m.user_id) || []);
  const memberName = (memberId: string) =>
    memberId === user.id
      ? "You"
      : profiles?.find((p) => p.id === memberId)?.display_name ||
        "Team member " + memberId.slice(0, 6);
  const { data: invitations, error: inviteError } = manager
    ? await client
        .from("invitations")
        .select("id,email,role,expires_at,accepted_at,revoked_at")
        .eq("workspace_id", id)
        .order("created_at", { ascending: false })
        .limit(50)
    : { data: null, error: null };
  const { data: events } = manager
    ? await client
        .from("audit_events")
        .select("id,action,created_at")
        .eq("workspace_id", id)
        .order("created_at", { ascending: false })
        .limit(20)
    : { data: null };
  return (
    <WorkspaceShell email={user.email}>
      <div className="mb-8">
        <p className="mb-2 text-sm font-semibold uppercase tracking-wider text-emerald-700">
          Workspace · {role}
        </p>
        <h1 className="text-3xl font-bold">{workspace.name}</h1>
        <p className="mt-3 text-slate-600">
          Manage your workspace, find leads, and review sales opportunities.
        </p>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className={panel}>
          <h2 className="mb-5 text-xl font-bold">Workspace settings</h2>
          <Link className="mb-4 inline-block font-semibold text-emerald-800 underline" href={"/app/" + id + "/settings"}>Business, targeting, and saved searches</Link>
          <Link className="mb-4 ml-4 inline-block font-semibold text-emerald-800 underline" href={"/app/" + id + "/jobs"}>Job monitor</Link>
          <Link className="mb-4 ml-4 inline-block font-semibold text-emerald-800 underline" href={"/app/" + id + "/discovery"}>Business discovery</Link>
          <Link className="mb-4 ml-4 inline-block font-semibold text-emerald-800 underline" href={"/app/" + id + "/leads"}>Lead pipeline</Link>
          <Link className="mb-4 ml-4 inline-block font-semibold text-emerald-800 underline" href={"/app/" + id + "/scoring"}>Qualification dashboard</Link>
          <Link className="mb-4 ml-4 inline-block font-semibold text-emerald-800 underline" href={"/app/" + id + "/delivery"}>Email delivery</Link>
          {manager ? (
            <ActionForm action={workspaceMutation}>
              <Hidden op="update" id={id} />
              <Field
                name="name"
                label="Workspace name"
                value={workspace.name}
                minLength={2}
                maxLength={100}
              />
              <Field
                name="timezone"
                label="Timezone · IANA name"
                value={prefs?.timezone || "UTC"}
                maxLength={100}
              />
            </ActionForm>
          ) : (
            <p className="text-sm text-slate-600">
              Timezone · {prefs?.timezone || "UTC"}. An owner or administrator
              can change these settings.
            </p>
          )}
        </section>
        <section className={panel}>
          <h2 className="mb-4 text-xl font-bold">Team members</h2>
          <p className="mb-5 text-xs text-slate-500">
            Teammates can set their display names under My profile.
          </p>
          <ul className="divide-y divide-slate-200">
            {members?.map((m) => (
              <li key={m.user_id} className="py-4">
                <p className="break-all text-sm font-medium">
                  {memberName(m.user_id)}
                </p>
                <p className="mb-3 text-xs capitalize text-slate-500">
                  {m.role}
                </p>
                {manager &&
                  m.role !== "owner" &&
                  m.user_id !== user.id &&
                  (role === "owner" || m.role !== "admin") && (
                    <div className="space-y-3">
                      <ActionForm
                        action={workspaceMutation}
                        label="Change role"
                      >
                        <Hidden op="role" id={id} />
                        <input type="hidden" name="member" value={m.user_id} />
                        <label className="text-sm">
                          Role{" "}
                          <select
                            name="role"
                            defaultValue={m.role}
                            className="ml-2 rounded border px-3 py-2"
                          >
                            {(role === "owner"
                              ? ["admin", "member", "viewer"]
                              : ["member", "viewer"]
                            ).map((r) => (
                              <option key={r}>{r}</option>
                            ))}
                          </select>
                        </label>
                      </ActionForm>
                      <ActionForm
                        action={workspaceMutation}
                        label="Remove member"
                        danger
                      >
                        <Hidden op="remove" id={id} />
                        <input type="hidden" name="member" value={m.user_id} />
                      </ActionForm>
                    </div>
                  )}
              </li>
            ))}
          </ul>
          {role !== "owner" && (
            <div className="mt-5 border-t border-slate-200 pt-5">
              <ActionForm
                action={workspaceMutation}
                label="Leave workspace"
                danger
              >
                <Hidden op="remove" id={id} />
                <input type="hidden" name="member" value={user.id} />
              </ActionForm>
            </div>
          )}
        </section>
        {manager && (
          <section className={panel}>
            <h2 className="mb-3 text-xl font-bold">Invite a colleague</h2>
            <p className="mb-5 text-sm text-slate-600">
              Create a private invitation link for a verified email address.
              Share it directly with your colleague.
            </p>
            <ActionForm action={workspaceMutation} label="Create invitation">
              <Hidden op="invite" id={id} />
              <Field
                name="email"
                label="Colleague email"
                type="email"
                maxLength={254}
              />
              <label className="block text-sm">
                Role
                <select
                  name="role"
                  defaultValue="member"
                  className="mt-2 block w-full rounded-lg border px-3 py-2"
                >
                  {(role === "owner"
                    ? ["admin", "member", "viewer"]
                    : ["member", "viewer"]
                  ).map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </label>
            </ActionForm>
          </section>
        )}
        {manager && (
          <section className={panel}>
            <h2 className="mb-4 text-xl font-bold">Recent invitations</h2>
            {inviteError ? (
              <p role="alert">Could not load invitations.</p>
            ) : (
              <ul className="divide-y divide-slate-200">
                {invitations?.map((i) => (
                  <li key={i.id} className="space-y-2 py-3">
                    <p className="break-all text-sm">
                      {i.email} · {i.role}
                    </p>
                    <p className="text-xs text-slate-500">
                      {i.accepted_at
                        ? "Accepted"
                        : i.revoked_at
                          ? "Revoked"
                          : new Date(i.expires_at) <= new Date()
                            ? "Expired"
                            : "Pending"}{" "}
                      · expires{" "}
                      {new Date(i.expires_at).toISOString().slice(0, 10)} UTC
                    </p>
                    {!i.accepted_at &&
                      !i.revoked_at &&
                      (role === "owner" || i.role !== "admin") && (
                        <ActionForm
                          action={workspaceMutation}
                          label="Revoke invitation"
                          danger
                        >
                          <Hidden op="revoke" id={id} />
                          <input type="hidden" name="invitation" value={i.id} />
                        </ActionForm>
                      )}
                  </li>
                ))}
              </ul>
            )}
            {!invitations?.length && !inviteError && (
              <p className="text-sm text-slate-500">No invitations yet.</p>
            )}
          </section>
        )}
        {role === "owner" && (
          <section className={panel}>
            <h2 className="mb-3 text-xl font-bold">Transfer ownership</h2>
            <p className="mb-5 text-sm text-slate-600">
              The selected team member becomes owner. You become an
              administrator. Type TRANSFER to confirm.
            </p>
            {members && members.length > 1 ? (
              <ActionForm
                action={workspaceMutation}
                label="Transfer ownership"
                danger
              >
                <Hidden op="transfer" id={id} />
                <label className="block text-sm">
                  New owner
                  <select
                    name="member"
                    className="mt-2 block w-full rounded border p-2"
                  >
                    {members
                      .filter((m) => m.user_id !== user.id)
                      .map((m) => (
                        <option value={m.user_id} key={m.user_id}>
                          {memberName(m.user_id)} · {m.role}
                        </option>
                      ))}
                  </select>
                </label>
                <Field name="confirmation" label="Confirmation" />
              </ActionForm>
            ) : (
              <p className="text-sm text-slate-500">
                Invite another member before transferring ownership.
              </p>
            )}
          </section>
        )}
        {manager && (
          <section className={panel}>
            <h2 className="mb-4 text-xl font-bold">Recent activity</h2>
            <ul className="space-y-3">
              {events?.map((e) => (
                <li key={e.id} className="text-sm">
                  <span>
                    {e.action.replaceAll(".", " · ").replaceAll("_", " ")}
                  </span>
                  <span className="mt-1 block text-xs text-slate-500">
                    {new Date(e.created_at)
                      .toISOString()
                      .replace("T", " ")
                      .slice(0, 19)}{" "}
                    UTC
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </WorkspaceShell>
  );
}
