export const dynamic = "force-dynamic";
import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { ActionForm, Field } from "@/components/action-form";
import { resetPassword } from "@/app/auth/actions";
import { requireUser } from "@/server/session";
export default async function Page() {
  await requireUser("/reset-password");
  return (
    <AuthShell title="Set a new password">
      <ActionForm action={resetPassword} label="Update password">
        <Field
          name="newPassword"
          label="New password · at least 12 characters"
          type="password"
          minLength={12}
          maxLength={128}
        />
        <Field
          name="confirmPassword"
          label="Confirm new password"
          type="password"
          minLength={12}
          maxLength={128}
        />
      </ActionForm>
      <Link
        href="/app"
        className="mt-5 block text-sm text-emerald-700 underline"
      >
        Return to workspaces
      </Link>
    </AuthShell>
  );
}
