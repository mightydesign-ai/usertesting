"use client";

import { useActionState } from "react";

export type ActionState = { error?: string; notice?: string };

/** A form bound to a server action that returns { error } or { notice }, shown under the fields. */
export function ActionForm({
  action,
  submitLabel,
  children,
  className,
}: {
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  submitLabel: string;
  children: React.ReactNode;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className={className}>
      {children}
      <button className="primary" type="submit" disabled={pending}>{submitLabel}</button>
      {state.error && <p className="error" role="alert">{state.error}</p>}
      {state.notice && <p className="notice" role="status">{state.notice}</p>}
    </form>
  );
}
