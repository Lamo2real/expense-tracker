import type { ComponentChildren } from "preact";
import { useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import { api, ApiFail, newId } from "../../lib/api";
import { month as monthName } from "../../lib/format";
import { mutate } from "../../lib/store";
import { Button, toast, toastFail } from "../../ui";
import { errorText, t } from "./copy";
import { later } from "./logic";
import { addOpen } from "./open";

interface Saving {
  path: "/api/recurring" | "/api/loans" | "/api/purchases";
  id?: string; // set when an existing item changes
  body: object;
  name: string;
}

/** Saves, closes the sheet and offers undo for new things. The sheet stays open when it fails. */
export function useSave() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fresh] = useState(newId);

  const save = async ({ path, id, body, name }: Saving) => {
    const request = addOpen.value;
    setBusy(true);
    setError(null);
    try {
      const item = await mutate(() =>
        id ? api.put<{ id: string }>(`${path}/${id}`, body) : api.post<{ id: string }>(path, { ...body, id: fresh }));
      if (addOpen.value === request) addOpen.value = null;
      const undo = () => {
        mutate(() => api.del(`${path}/${item.id}`)).then(
          () => toast(t("removed", { name })),
          () => toastFail(t("failed")),
        );
      };
      toast(t(id ? "saved" : "added", { name }), id ? {} : { undo });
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

interface MonthSelectProps {
  label: string;
  value: string;
  onChange: (month: string) => void;
  min: string;
  years: number; // how many years after min to offer
}

/** Two plain lists, because Safari and Firefox on computers have no month picker. */
export function MonthSelect({ label, value, onChange, min, years }: MonthSelectProps) {
  const id = useId();
  const [year, number] = value.split("-") as [string, string];
  const from = Math.min(Number(min.slice(0, 4)), Number(year));
  const to = Math.max(Number(min.slice(0, 4)) + years, Number(year));
  const pick = (y: string, m: string) => onChange(later(`${y}-${m}`, min));

  return (
    <div role="group" aria-labelledby={id}>
      <p id={id} class="field-label add-label">{label}</p>
      <div class="add-pair">
        <select class="input add-select" aria-label={t("month")} value={number} onChange={(e) => pick(year, e.currentTarget.value)}>
          {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0")).map((m) => (
            <option key={m} value={m} disabled={`${year}-${m}` < min}>{monthName(`2024-${m}`, "name")}</option>
          ))}
        </select>
        <select class="input add-select" aria-label={t("year")} value={year} onChange={(e) => pick(e.currentTarget.value, number)}>
          {Array.from({ length: to - from + 1 }, (_, i) => String(from + i)).map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>
    </div>
  );
}
