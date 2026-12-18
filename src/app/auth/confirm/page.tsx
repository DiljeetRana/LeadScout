export const dynamic = "force-dynamic";
import { AuthShell } from "@/components/auth-shell";
import { ActionForm } from "@/components/action-form";
import { confirmEmail } from "../actions";
export default async function Confirm({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  return (
    <AuthShell title="Confirm your email">
      <p className="mb-5 text-sm text-slate-600">
        Continue to verify your email or open your password recovery session.
        Confirmation happens when you press the button.
      </p>
      <ActionForm action={confirmEmail} label="Confirm and continue">
        <input
          type="hidden"
          name="token_hash"
          value={params.token_hash || ""}
        />
        <input type="hidden" name="type" value={params.type || ""} />
        <input type="hidden" name="next" value={params.next || "/app"} />
      </ActionForm>
    </AuthShell>
  );
}
