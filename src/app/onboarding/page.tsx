export const dynamic = "force-dynamic";
import { requireUser } from "@/server/session";
import { WorkspaceShell } from "@/components/workspace-shell";
import { ActionForm, Field } from "@/components/action-form";
import { workspaceMutation } from "@/app/workspace-actions";
export default async function Onboarding() {
  const { user } = await requireUser("/onboarding");
  return (
    <WorkspaceShell email={user.email}>
      <section className="max-w-lg rounded-2xl border border-slate-200 bg-white p-7">
        <h1 className="mb-3 text-2xl font-bold">Create your workspace</h1>
        <p className="mb-6 text-sm leading-relaxed text-slate-600">
          Each workspace has its own team and data. You will become its owner.
        </p>
        <ActionForm action={workspaceMutation} label="Create workspace">
          <input type="hidden" name="op" value="create" />
          <Field
            name="name"
            label="Workspace name"
            minLength={2}
            maxLength={100}
          />
        </ActionForm>
      </section>
    </WorkspaceShell>
  );
}
