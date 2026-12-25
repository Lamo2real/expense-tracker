import { useId, useState } from "preact/hooks";
import { dayString, shiftMonth } from "../../lib/date";
import type { Loan, LoanMethod } from "../../lib/types";
import { Button, Field, Icon, MoneyInput, MonthSelect, TextInput } from "../../ui";
import { savedName } from "./companies";
import { CompanyField } from "./CompanyField";
import { t } from "./copy";
import { Form, useSave } from "./form";
import { LoanPreview } from "./LoanPreview";
import { buildLoan, draftFromLoan, later, loanChanges, type LoanDraft, type LoanField } from "./logic";

const METHODS: LoanMethod[] = ["straight", "annuity", "fixed"];
const FOLDED: LoanField[] = ["start", "rates", "extras"];
const YEARS_AHEAD = 50;

export function LoanForm({ edit }: { edit?: Loan }) {
  const today = dayString();
  const [draft, setDraft] = useState(() => draftFromLoan(edit, today));
  const [tried, setTried] = useState(false);
  const [more, setMore] = useState(false);
  const { save, busy, error } = useSave();

  const set = (change: Partial<LoanDraft>) => setDraft((old) => ({ ...old, ...change }));
  // The maths starts at the first payment, so once that has passed we need the sum from before it.
  const begun = edit !== undefined || (draft.start !== "" && draft.start < today);
  const { input, missing } = buildLoan(draft, t("loan"));
  // An unfinished extra row must not take the preview away.
  const preview = input ?? buildLoan({ ...draft, rates: [], extras: [] }, t("loan")).input;
  const need = (field: LoanField, text: string) => (tried && missing.includes(field) ? text : null);
  const rates = <Rates draft={draft} set={set} error={need("rates", t("needRates"))} />;

  const submit = () => {
    setTried(true);
    if (!input) {
      if (missing.some((field) => FOLDED.includes(field) && !(edit && field === "rates"))) setMore(true);
      return false;
    }
    const name = savedName(input.name, input.service);
    const loan = { ...input, name };
    save({ path: "/api/loans", id: edit?.id, body: edit ? loanChanges(edit, loan) : loan, name });
    return true;
  };

  return (
    <Form class="add-loan" onSubmit={submit} busy={busy} error={error} label={t(edit ? "save" : "add")}
      aside={<LoanPreview loan={preview} />}>
      <Field label={t(begun ? "owedAt" : "owed")} hint={begun ? t("owedAtHint") : undefined} error={need("principal", t("needAmount"))}>
        <MoneyInput value={draft.principal} onInput={(principal) => set({ principal })} autofocus={!edit} />
      </Field>
      <PercentField label={t(edit ? "interestAt" : "interest")} hint={edit && t("interestAtHint")} value={draft.percent} onInput={(percent) => set({ percent })}
        error={need("percent", t("needPercent"))} />
      {edit && rates}
      <MethodPicker value={draft.method} onChange={(method) => set({ method })} />
      {draft.method === "fixed" ? (
        <Field label={t("payment")} hint={edit && t("paymentHint")} error={need("payment", t("needAmount"))}>
          <MoneyInput value={draft.payment} onInput={(payment) => set({ payment })} />
        </Field>
      ) : (
        <Term draft={draft} set={set} error={need("term", t("needTerm"))} />
      )}
      <CompanyField label={t("loanName")} hint={t("loanNameHint")} name={draft.name} service={draft.service}
        kinds={["loans"]} popular onChange={(name, service) => set({ name, service })} />
      <details class="add-more" open={more} onToggle={(e) => setMore(e.currentTarget.open)}>
        <summary>
          <span>
            <span class="field-label">{t("more")}</span>
            <span class="add-note">{t(edit ? "moreTextEdit" : "moreText")}</span>
          </span>
          <Icon name="chevron-down" />
        </summary>
        <div class="add-fields">
          <Field label={t("firstDay")} error={need("start", t(draft.start ? "needYear" : "needDate"))}>
            <TextInput type="date" value={draft.start} onInput={(start) => set({ start })} />
          </Field>
          <Extras draft={draft} set={set} error={need("extras", t("needExtras"))} />
          {!edit && rates}
        </div>
      </details>
    </Form>
  );
}

interface PercentFieldProps { label: string; hint?: string; value: string; onInput: (value: string) => void; error?: string | null }

function PercentField({ label, hint = t("interestHint"), value, onInput, error }: PercentFieldProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      <span class="add-percent">
        <TextInput value={value} onInput={onInput} inputMode="decimal" autocomplete="off" maxLength={7} />
        <span aria-hidden="true">%</span>
      </span>
    </Field>
  );
}

function MethodPicker({ value, onChange }: { value: LoanMethod; onChange: (method: LoanMethod) => void }) {
  const name = useId();
  return (
    <fieldset>
      <legend class="field-label add-label">{t("how")}</legend>
      <div class="add-methods">
        {METHODS.map((method) => (
          <label key={method} class="add-method">
            <input type="radio" name={name} checked={method === value} onChange={() => onChange(method)} />
            <span>
              <span class="add-method-name">{t(method)}</span>
              <span class="add-note">{t(`${method}Text`)}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface PartProps { draft: LoanDraft; set: (change: Partial<LoanDraft>) => void; error: string | null }

function Term({ draft, set, error }: PartProps) {
  const id = useId();
  const number = { inputMode: "numeric", autocomplete: "off", maxLength: 4, "aria-invalid": error ? true : undefined, "aria-describedby": id } as const;
  return (
    <fieldset>
      <legend class="field-label add-label">{t("term")}</legend>
      <div class="add-pair">
        <Field label={t("years")}><TextInput {...number} value={draft.years} onInput={(years) => set({ years })} placeholder="0" /></Field>
        <Field label={t("months")}><TextInput {...number} value={draft.months} onInput={(months) => set({ months })} placeholder="0" /></Field>
      </div>
      <p id={id} class="field-error" aria-live="polite">{error}</p>
    </fieldset>
  );
}

const without = <T,>(rows: T[], index: number) => rows.filter((_, i) => i !== index);
const replaced = <T,>(rows: T[], index: number, change: Partial<T>) => rows.map((row, i) => (i === index ? { ...row, ...change } : row));

function RemoveButton({ onClick }: { onClick: () => void }) {
  // The button goes away with its row, so the focus moves to the one that adds rows. Only a keyboard needs to scroll there.
  const remove = (button: HTMLElement) => {
    const add = button.closest(".add-rows")!.querySelector<HTMLElement>(".btn")!;
    onClick();
    add.focus({ preventScroll: !button.matches(":focus-visible") });
  };
  return <button type="button" class="add-remove" onClick={(e) => remove(e.currentTarget)}><Icon name="trash" size={20} />{t("remove")}</button>;
}

function Extras({ draft, set, error }: PartProps) {
  const thisMonth = dayString().slice(0, 7);
  const min = draft.start.slice(0, 7) || thisMonth;
  return (
    <section class="add-rows">
      <h3 class="field-label">{t("extras")}</h3>
      {draft.extras.map((row, i) => (
        <div key={i} class="add-block">
          <Field label={t("extraAmount")}>
            <MoneyInput value={row.amount} onInput={(amount) => set({ extras: replaced(draft.extras, i, { amount }) })} />
          </Field>
          <MonthSelect label={t("when")} value={row.month} min={min} years={YEARS_AHEAD}
            onChange={(month) => set({ extras: replaced(draft.extras, i, { month }) })} />
          <RemoveButton onClick={() => set({ extras: without(draft.extras, i) })} />
        </div>
      ))}
      {error && <p class="field-error" role="alert">{error}</p>}
      <Button icon="plus" onClick={() => set({ extras: [...draft.extras, { month: later(thisMonth, min), amount: null }] })}>{t("extraAdd")}</Button>
    </section>
  );
}

function Rates({ draft, set, error }: PartProps) {
  const thisMonth = dayString().slice(0, 7);
  const min = shiftMonth(draft.start.slice(0, 7) || thisMonth, 1);
  const last = draft.rates.at(-1)?.month;
  return (
    <section class="add-rows">
      <h3 class="field-label">{t("rates")}</h3>
      {draft.rates.map((row, i) => (
        <div key={i} class="add-block">
          <PercentField label={t("rateNew")} value={row.percent}
            onInput={(percent) => set({ rates: replaced(draft.rates, i, { percent }) })} />
          <MonthSelect label={t("when")} value={row.month} min={min} years={YEARS_AHEAD}
            onChange={(month) => set({ rates: replaced(draft.rates, i, { month }) })} />
          <RemoveButton onClick={() => set({ rates: without(draft.rates, i) })} />
        </div>
      ))}
      {error && <p class="field-error" role="alert">{error}</p>}
      <Button icon="plus"
        onClick={() => set({ rates: [...draft.rates, { month: later(last ? shiftMonth(last, 1) : thisMonth, min), percent: "" }] })}>
        {t("rateAdd")}
      </Button>
    </section>
  );
}
