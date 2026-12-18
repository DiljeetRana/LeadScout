export const dynamic = "force-dynamic";
import { AuthShell } from "@/components/auth-shell";
import { ActionForm, Field } from "@/components/action-form";
import { forgotPassword } from "@/app/auth/actions";
export default function Page() {
  return (
    <AuthShell title="Reset your password">
      <ActionForm action={forgotPassword} label="Send reset link">
        <Field
          name="email"
          label="Email address"
          type="email"
          maxLength={254}
        />
      </ActionForm>
    </AuthShell>
  );
}
