export const dynamic = "force-dynamic";
import { AuthShell } from "@/components/auth-shell";
import { ActionForm, Field } from "@/components/action-form";
import { resendConfirmation } from "@/app/auth/actions";
export default function Page() {
  return (
    <AuthShell title="Confirm your account">
      <ActionForm action={resendConfirmation} label="Resend confirmation">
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
