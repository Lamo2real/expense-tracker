import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { api, ApiFail, newId } from "../../lib/api";
import { mutate } from "../../lib/store";
import { Button, toast, toastFail } from "../../ui";
import { errorText, t } from "./copy";
import { addOpen } from "./open";

interface Saving {
  path: "/api/recurring" | "/api/loans" | "/api/purchases";
  id?: string; // set when an existing item changes
  body: object;
  name: string;
}

/** Says that something new was added, with undo. */
export function toastAdded({ path, id, name }: Required<Omit<Saving, "body">>) {
  const undo = () => {
    mutate(() => api.del(`${path}/${id}`)).then(
      () => toast(t("removed", { name })),
      () => toastFail(t("failed")),
    );
  };
  toast(t("added", { name }), { undo });
}

/** Saves, closes the sheet and offers undo for new things. The sheet stays open when it fails. `draftId` is the id for something new. */
export function useSave(draftId?: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fresh] = useState(() => draftId ?? newId());

  const save = async ({ path, id, body, name }: Saving) => {
    const request = addOpen.value;
    setBusy(true);
    setError(null);
    try {
      const item = await mutate(() =>
        id ? api.put<{ id: string }>(`${path}/${id}`, body) : api.post<{ id: string }>(path, { ...body, id: fresh }));
      if (addOpen.value === request) addOpen.value = null;
      if (id) toast(t("saved", { name }));
      else toastAdded({ path, id: item.id, name });
    } catch (fail) {
      setError(fail instanceof ApiFail ? fail.code : "server_error");
    } finally {
      setBusy(false);
    }
  };
  return { save, busy, error };
}

interface FormProps {
  /** Sends the form, or returns false when an answer is missing. */
  onSubmit: () => boolean;
  busy: boolean;
  error: string | null;
  label: string;
  class?: string;
  aside?: ComponentChildren;
  children: ComponentChildren;
}

export function Form({ onSubmit, busy, error, label, class: extra = "", aside, children }: FormProps) {
  const form = useRef<HTMLFormElement>(null);
  const [failed, setFailed] = useState(0);

  // The dialog only handles autofocus when it opens, not when a step changes.
  useLayoutEffect(() => form.current!.querySelector<HTMLElement>("[autofocus]")?.focus(), []);
  useLayoutEffect(() => {
    if (!failed) return;
    const missing = form.current!.querySelector<HTMLElement>("[aria-invalid='true'], .choice-missing input");
    missing?.focus();
    // The focus alone may leave the question above it out of sight, or what is wrong below it, behind the button.
    const question = missing?.closest("fieldset, .field");
    question?.scrollIntoView({ block: question.matches(".choice") ? "start" : "nearest" });
  }, [failed]);

  return (
    <form ref={form} class={`add-form ${extra}`} noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy && !onSubmit()) setFailed((n) => n + 1);
      }}>
      <div class="add-fields">{children}</div>
      <div class="add-side">
        {aside}
        <div class="add-save">
          {error && <p class="add-error" role="alert">{errorText(error)}</p>}
          <Button variant="cta" type="submit" full busy={busy}>{label}</Button>
        </div>
      </div>
    </form>
  );
}
