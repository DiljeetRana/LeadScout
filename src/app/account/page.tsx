export const dynamic = "force-dynamic";
import { requireUser } from "@/server/session";
import { WorkspaceShell } from "@/components/workspace-shell";
import { ActionForm, Field } from "@/components/action-form";
import { workspaceMutation } from "@/app/workspace-actions";
export default async function Account() {
  const { client, user } = await requireUser("/account");
  const { data, error } = await client
    .from("profiles")
    .select("display_name")
    .eq("id", user.id)
    .maybeSingle();
  return (
    <WorkspaceShell email={user.email}>
      <section className="max-w-lg rounded-2xl border border-slate-200 bg-white p-7">
        <h1 className="text-2xl font-bold">My profile</h1>
        <p className="my-5 text-sm text-slate-600">
          Verified email · {user.email}
        </p>
        {error && (
          <p role="alert" className="mb-4 text-red-700">
            Could not load your profile.
          </p>
        )}
        <ActionForm action={workspaceMutation}>
          <input type="hidden" name="op" value="profile" />
          <Field
            name="name"
            label="Display name"
            value={data?.display_name || ""}
            maxLength={100}
            required={false}
          />
        </ActionForm>
      </section>
    </WorkspaceShell>
  );
}
