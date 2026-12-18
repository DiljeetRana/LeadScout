"use client";
import { useActionState } from "react";
export type ActionState = { error?: string; success?: string; link?: string };
export type FormAction = (
  state: ActionState,
  form: FormData,
) => Promise<ActionState>;
export function ActionForm({
  action,
  children,
  label = "Save",
  danger = false,
}: {
  action: FormAction;
  children: React.ReactNode;
  label?: string;
  danger?: boolean;
}) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form action={run} className="space-y-4">
      {children}
      <button
        disabled={pending}
        className={
          "rounded-lg px-4 py-2.5 font-semibold text-white disabled:opacity-50 " +
          (danger ? "bg-red-700" : "bg-emerald-700 hover:bg-emerald-800")
        }
      >
        {pending ? "Please wait…" : label}
      </button>
      <div aria-live="polite">
        {state.error && (
          <p role="alert" className="text-sm text-red-700">
            {state.error}
          </p>
        )}
        {state.success && (
          <p className="text-sm text-emerald-800">{state.success}</p>
        )}
        {state.link && (
          <label className="block text-sm">
            Invitation link — share privately with the intended recipient
            <input
              readOnly
              value={state.link}
              onFocus={(e) => e.target.select()}
              className="mt-2 w-full rounded border p-2"
            />
            <span className="mt-1 block text-xs text-slate-500">
              Shown only once. Revoke the invitation if the link is exposed.
            </span>
          </label>
        )}
      </div>
    </form>
  );
}
export function Field({
  name,
  label,
  type = "text",
  value,
  required = true,
  minLength,
  maxLength,
}: {
  name: string;
  label: string;
  type?: string;
  value?: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
}) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <input
        name={name}
        type={type}
        defaultValue={value}
        required={required}
        minLength={minLength}
        maxLength={maxLength}
        autoComplete={
          type === "password"
            ? name === "newPassword"
              ? "new-password"
              : "current-password"
            : type === "email"
              ? "email"
              : "off"
        }
        className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5"
      />
    </label>
  );
}
