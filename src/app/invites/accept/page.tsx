export const dynamic = "force-dynamic";
import { AuthShell } from "@/components/auth-shell";
import { ActionForm } from "@/components/action-form";
import { workspaceMutation } from "@/app/workspace-actions";
import { requireUser } from "@/server/session";
export default async function Accept({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  const valid = typeof token === "string" && /^[a-f0-9]{64}$/.test(token);
  if (!valid)
    return (
      <AuthShell title="Invitation unavailable">
        <p>
          This invitation link is incomplete. Ask your workspace administrator
          for a new one.
        </p>
      </AuthShell>
    );
  const { user } = await requireUser("/invites/accept?token=" + token);
  return (
    <AuthShell title="Join your team">
      <p className="mb-5 text-sm leading-relaxed text-slate-600">
        Accept this invitation as {user.email}. Your verified email must match
        the invitation. Links expire after 7 days and can be used once.
      </p>
      <ActionForm action={workspaceMutation} label="Accept invitation">
        <input type="hidden" name="op" value="accept" />
        <input type="hidden" name="token" value={token} />
      </ActionForm>
    </AuthShell>
  );
}
