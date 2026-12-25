import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { api, ApiFail, newId } from "../../lib/api";
import { forgetShared } from "../../lib/share";
import { mutate, session } from "../../lib/store";
import type { Waiting } from "../../lib/types";
import { Button, toast, toastFail } from "../../ui";
import { t as waitingText } from "../waiting/copy";
import { putBack, setRemoved } from "../waiting/removed";
import { errorText, t } from "./copy";
import { addOpen } from "./open";

interface Saving {
  path: "/api/recurring" | "/api/loans" | "/api/purchases";
  id?: string; // set when an existing item changes
  body: object;
  name: string;
}

/** Says that something new was added, with undo. A payment from the phone then waits on Home again. */
export function toastAdded({ path, id, name, waiting }: Required<Omit<Saving, "body">> & { waiting?: Waiting }) {
  const undo = () => {
    mutate(async () => {
      if (waiting) await putBack(waiting); // first, so that a failure on the way loses nothing
      await api.del(`${path}/${id}`);
      if (waiting) setRemoved(waiting.id, false);
    }).then(
      () => toast(waiting ? waitingText("back") : t("removed", { name })),
      () => toastFail(t("failed")),
    );
  };
  toast(t("added", { name }), { undo });
}

/** Saves, closes the sheet and offers undo for new things. The sheet stays open when it fails, and a message says so if it was closed by then. `waiting` is the payment from the phone that is added. */
export function useSave(waiting?: Waiting) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fresh] = useState(() => waiting?.id ?? newId());

  const save = async ({ path, id, body, name }: Saving) => {
    const request = addOpen.value;
    if (id && !Object.keys(body).length) { // nothing was changed
      addOpen.value = null;
      toast(t("saved", { name }));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const item = await mutate(async () => {
        if (id) return api.put<{ id: string }>(`${path}/${id}`, body);
        const added = await api.post<{ id: string }>(path, { ...body, id: fresh });
        // Both also when the refresh after it is slow or fails.
        if (waiting) setRemoved(waiting.id, true);
        if (request?.draft?.shared) await forgetShared();
        return added;
      });
      if (addOpen.value === request) addOpen.value = null;
      if (id) toast(t("saved", { name }));
      else toastAdded({ path, id: item.id, name, waiting });
    } catch (fail) {
      const code = fail instanceof ApiFail ? fail.code : "server_error";
      if (addOpen.value === request) setError(code);
      else if (session.value === "in") toastFail(t("notSaved", { name, reason: errorText(code) }));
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
    // The rows for new interest and extra payments have one message for the whole row, and no field that is marked.
    if (!missing) form.current!.querySelector(".add-rows .field-error")?.scrollIntoView({ block: "nearest" });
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
