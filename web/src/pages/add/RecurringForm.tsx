import { useState } from "preact/hooks";
import { serviceById } from "../../data/services";
import { dayString, shiftMonth } from "../../lib/date";
import { categoryName, exactMoney, money, month } from "../../lib/format";
import type { Category, Recurring, RecurringInput } from "../../lib/types";
import { Choice, Field, MoneyInput, ServiceLogo, TextInput } from "../../ui";
import { priceAt, termsAt } from "../costs/logic";
import { savedName } from "./companies";
import { CompanyField } from "./CompanyField";
import { t } from "./copy";
import { Form, MonthSelect, useSave } from "./form";
import { goodYear, later, startLimit } from "./logic";
import type { Picked } from "./Pickers";

const EVERY = [1, 2, 3, 6, 12] as const;
const CATEGORIES: Category[] = [
  "home", "electricity", "water", "heating", "subscriptions", "phone", "insurance", "transport",
  "food", "health", "family", "fun", "savings", "other",
];

/** Price and how often, for subscriptions and bills. */
export function RecurringForm({ picked, edit }: { picked: Picked; edit?: Recurring }) {
  const today = dayString();
  const [start, setStart] = useState(edit?.start ?? today);
  const firstMonth = (start || edit?.start || today).slice(0, 7);
  const changeMonth = later(today.slice(0, 7), firstMonth);

  const bill = picked.category !== "subscriptions" && !picked.service;
  // A bill starts as "Electricity"; the field asks for the company instead of repeating that.
  const [name, setName] = useState(edit || !bill ? picked.name : "");
  const [service, setService] = useState(picked.service);
  // "Other" is no answer yet, so a company that is typed may give it.
  const [chosenCategory, setCategory] = useState(edit || picked.category !== "other" ? picked.category : null);
  const known = serviceById(service)?.category;
  const category = chosenCategory ?? (known && CATEGORIES.includes(known) ? known : picked.category);
  const [chosenFrom, setFrom] = useState(changeMonth);
  const from = later(chosenFrom, firstMonth);
  const old = edit && termsAt(edit, from);
  const [typed, setTyped] = useState<{ amount: number | null } | null>(null);
  const amount = typed ? typed.amount : old?.amount ?? null; // until something is typed, the price of the chosen month
  const [chosenEvery, setEvery] = useState<Recurring["every"] | null>(null);
  const every = chosenEvery ?? old?.every ?? 1;
  const [tried, setTried] = useState(false);
  const { save, busy, error } = useSave();

  const finalName = savedName(name.trim(), service) || (edit ? "" : picked.name);
  const newPrice = old !== undefined && amount !== null && amount !== old.amount;
  const newEvery = old !== undefined && every !== old.every;
  const pickMonth = newPrice || newEvery || (edit !== undefined && (edit.prices.length > 1 || from !== changeMonth));
  const limit = edit ? startLimit(edit) : null;
  const startError = !start ? t("needDate") : !goodYear(start) ? t("needYear")
    : limit && start.slice(0, 7) >= limit ? t("needEarlier", { month: month(limit) }) : null;
  const nextPrice = edit?.prices.find((p) => p.from > from);

  const submit = () => {
    setTried(true);
    if (!amount || !finalName || startError) return false;
    const shared = { name: finalName, category, service };
    const body = edit
      ? { ...shared, ...(newPrice && { amount }), ...(newEvery && { every }), ...((newPrice || newEvery) && { from }), ...(start !== edit.start && { start }) }
      : { ...shared, every, start, amount } satisfies RecurringInput;
    save({ path: "/api/recurring", id: edit?.id, body, name: finalName });
    return true;
  };

  const nameField = (
    <CompanyField label={t(edit || !picked.name ? "name" : bill ? "company" : "nameOptional")}
      error={tried && !finalName ? t("needName") : null} autofocus={!edit && !picked.name}
      name={name} service={service} kinds={[category]} popular={bill && category !== "home" && category !== "other"}
      suggest={!picked.service || service !== picked.service}
      onChange={(nextName, nextService) => { setName(nextName); setService(nextService); }}
      onPick={(s) => { if (picked.category === "other" && CATEGORIES.includes(s.category)) setCategory(s.category); }} />
  );

  return (
    <Form onSubmit={submit} busy={busy} error={error} label={t(edit ? "save" : "add")}>
      <div class="add-picked">
        <ServiceLogo service={service} name={finalName} category={category} size={56} />
        <p>{finalName || t("otherBill")}</p>
      </div>
      {!picked.name && nameField}
      <Field label={t("price")} error={tried && !amount ? t("needAmount") : null}
        hint={amount && every > 1 ? t("perMonth", { amount: money(amount / every) }) : undefined}>
        <MoneyInput value={amount} onInput={(next) => setTyped({ amount: next })} autofocus={!edit && picked.name !== ""} />
      </Field>
      {edit && pickMonth && (
        <div class="add-block">
          <MonthSelect label={t("priceFrom")} value={from} onChange={setFrom} min={firstMonth}
            years={Number(today.slice(0, 4)) + 2 - Number(firstMonth.slice(0, 4))} />
          {from > firstMonth && (
            <p class="add-note">{t("priceBefore", { amount: exactMoney(priceAt(edit, shiftMonth(from, -1))) })}</p>
          )}
          {nextPrice && (
            <p class="add-note">{t("priceAfter", { month: month(nextPrice.from), amount: exactMoney(nextPrice.amount) })}</p>
          )}
        </div>
      )}
      <Choice label={t("every")} value={every} onChange={setEvery}
        options={EVERY.map((value) => ({ value, label: t(`every${value}`) }))} />
      <Field label={t("firstDay")} hint={t("firstDayHint")} error={tried ? startError : null}>
        <TextInput type="date" value={start} onInput={setStart} />
      </Field>
      {picked.name && nameField}
      {(edit || picked.category === "other") && (
        <Field label={t("category")}>
          <select class="input add-select" value={category} onChange={(e) => setCategory(e.currentTarget.value as Category)}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{categoryName(c)}</option>)}
          </select>
        </Field>
      )}
    </Form>
  );
}
