"use client";

import { useActionState, useEffect, useId, useState } from "react";
import { saveSettings } from "./actions";
import type {
  Field,
  SettingsState,
  SettingsValues,
} from "@/features/settings/fields";

const inputStyle =
  "mt-1 block w-full rounded-md border border-slate-300 px-3 py-2";

export function SettingsForm({
  workspace,
  operation,
  item,
  fields = [],
  values = {},
  markets,
  readOnly,
  button = "Save",
}: {
  workspace: string;
  operation: string;
  item?: string;
  fields?: Field[];
  values?: SettingsValues;
  markets?: { id: string; label: string }[];
  readOnly?: boolean;
  button?: string;
}) {
  const [dirty, setDirty] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const id = useId();
  const [state, action, pending] = useActionState(
    async (_previous: SettingsState, form: FormData) => {
      const result = await saveSettings(_previous, form);
      if (result.saved) {
        setDirty(false);
        if (!item && (operation === "market" || operation === "search"))
          setDraft({});
      }
      return result;
    },
    {},
  );
  useEffect(() => {
    if (!dirty) return;
    const preventUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const confirmNavigation = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest("a[href]");
      if (
        link &&
        !link.getAttribute("href")?.startsWith("#") &&
        !window.confirm("Leave without saving your changes?")
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", preventUnload);
    document.addEventListener("click", confirmNavigation, true);
    return () => {
      window.removeEventListener("beforeunload", preventUnload);
      document.removeEventListener("click", confirmNavigation, true);
    };
  }, [dirty]);
  return (
    <form
      action={action}
      onChange={() => setDirty(true)}
      onSubmit={(event) => {
        if (operation === "archive" && !window.confirm("Archive this search?"))
          event.preventDefault();
      }}
    >
      <input type="hidden" name="workspace" value={workspace} />
      <input type="hidden" name="op" value={operation} />
      {item && <input type="hidden" name="item" value={item} />}
      <fieldset
        disabled={pending || readOnly}
        className={fields.length ? "grid gap-4 sm:grid-cols-2" : ""}
      >
        {fields.map(({ name, label, type, required, placeholder }) => {
          const value = values[name];
          const error = state.errors?.[name];
          const props = {
            name,
            required,
            placeholder,
            className: inputStyle,
            value:
              draft[name] ??
              (Array.isArray(value) ? value.join("\n") : (value ?? "")),
            onChange: (
              event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
            ) =>
              setDraft((previous) => ({
                ...previous,
                [name]: event.target.value,
              })),
            "aria-invalid": Boolean(error),
            "aria-describedby": error ? id + name : undefined,
          };
          return (
            <label key={name} className="block text-sm font-medium">
              {label}
              {type === "textarea" ? (
                <textarea {...props} rows={3} />
              ) : (
                <input
                  {...props}
                  type={type ?? "text"}
                  step={
                    type === "number" && name === "radius" ? "any" : undefined
                  }
                />
              )}
              {error && (
                <span id={id + name} className="text-red-800">
                  {error}
                </span>
              )}
            </label>
          );
        })}
        {markets && (
          <label className="block text-sm font-medium">
            Target market
            <select
              name="marketId"
              required
              className={inputStyle}
              value={draft.marketId ?? String(values.marketId ?? "")}
              onChange={(event) =>
                setDraft((previous) => ({
                  ...previous,
                  marketId: event.target.value,
                }))
              }
              aria-invalid={Boolean(state.errors?.marketId)}
            >
              <option value="">Choose a market</option>
              {markets.map((market) => (
                <option key={market.id} value={market.id}>
                  {market.label}
                </option>
              ))}
            </select>
            {state.errors?.marketId && (
              <span className="text-red-800">{state.errors.marketId}</span>
            )}
          </label>
        )}
        {!readOnly && (
          <div className={fields.length ? "sm:col-span-2" : ""}>
            <button className="rounded-md bg-emerald-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
              {button}
            </button>
          </div>
        )}
      </fieldset>
      <p role="status" className="mt-1 text-sm">
        {pending ? "Saving…" : state.message}
      </p>
    </form>
  );
}
