import { useState } from "preact/hooks";
import { dayString } from "../../lib/date";
import { categoryName } from "../../lib/format";
import type { Category, Purchase, PurchaseInput } from "../../lib/types";
import { Choice, Field, MoneyInput, TextInput } from "../../ui";
import { CompanyField } from "./CompanyField";
import { t } from "./copy";
import { Form, useSave } from "./form";
import { BUY_CATEGORIES } from "./logic";

export function PurchaseForm({ edit }: { edit?: Purchase }) {
  const today = dayString();
  const yesterday = dayString(-1);

  const [amount, setAmount] = useState<number | null>(edit?.amount ?? null);
  const [category, setCategory] = useState<Category | null>(edit?.category ?? null);
  const [date, setDate] = useState(edit?.date ?? today);
  const [otherDay, setOtherDay] = useState(date !== today && date !== yesterday);
  const [name, setName] = useState(edit?.name ?? "");
  const [service, setService] = useState(edit?.service ?? null);
  const [tried, setTried] = useState(false);
  const { save, busy, error } = useSave();

  const categories = !category || BUY_CATEGORIES.includes(category) ? BUY_CATEGORIES : [category, ...BUY_CATEGORIES];
  const day = otherDay ? "other" : date === today ? "today" : "yesterday";

  const submit = () => {
    setTried(true);
    if (!amount || !category || !date) return false;
    const body: PurchaseInput = { name: name.trim() || categoryName(category), category, service, date, amount };
    save({ path: "/api/purchases", id: edit?.id, body, name: body.name });
    return true;
  };

  return (
    <Form onSubmit={submit} busy={busy} error={error} label={t(edit ? "save" : "add")}>
      <Field label={t("amount")} error={tried && !amount ? t("needAmount") : null}>
        <MoneyInput value={amount} onInput={setAmount} autofocus={!edit} />
      </Field>
      <Choice label={t("bought")} value={category} onChange={setCategory} error={tried && !category ? t("needKind") : null}
        options={categories.map((value) => ({ value, label: categoryName(value), icon: value }))} />
      <CompanyField label={t("boughtOptional")} name={name} service={service} kinds={category ? [category] : []} popular
        onChange={(nextName, nextService) => { setName(nextName); setService(nextService); }}
        onPick={(s) => { if (BUY_CATEGORIES.includes(s.category)) setCategory(s.category); }} />
      <Choice label={t("when")} value={day}
        onChange={(next) => {
          setOtherDay(next === "other");
          if (next !== "other") setDate(next === "today" ? today : yesterday);
        }}
        options={[
          { value: "today", label: t("today") },
          { value: "yesterday", label: t("yesterday") },
          { value: "other", label: t("otherDay") },
        ]} />
      {otherDay && (
        <Field label={t("date")} error={tried && !date ? t("needDate") : null}>
          <TextInput type="date" value={date} onInput={setDate} />
        </Field>
      )}
    </Form>
  );
}
