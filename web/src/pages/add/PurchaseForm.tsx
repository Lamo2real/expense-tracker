import { useState } from "preact/hooks";
import { serviceById } from "../../data/services";
import { dayString } from "../../lib/date";
import { categoryName } from "../../lib/format";
import type { Category, Purchase, PurchaseInput } from "../../lib/types";
import { Choice, Field, MoneyInput, TextInput } from "../../ui";
import { savedName } from "./companies";
import { CompanyField } from "./CompanyField";
import { t } from "./copy";
import { Form, useSave } from "./form";
import { BUY_CATEGORIES, buyCategory, later } from "./logic";

export function PurchaseForm({ edit }: { edit?: Purchase }) {
  const today = dayString();
  const yesterday = dayString(-1);

  const [amount, setAmount] = useState<number | null>(edit?.amount ?? null);
  const [chosen, setCategory] = useState<Category | null>(edit?.category ?? null);
  const [date, setDate] = useState(edit?.date ?? today);
  const [otherDay, setOtherDay] = useState(date !== today && date !== yesterday);
  const [name, setName] = useState(edit?.name ?? "");
  const [service, setService] = useState(edit?.service ?? null);
  // Until a tile is pressed, the company says what was bought.
  const category = chosen ?? buyCategory(serviceById(service)?.category);
  const [tried, setTried] = useState(false);
  const { save, busy, error } = useSave();

  const categories = !category || BUY_CATEGORIES.includes(category) ? BUY_CATEGORIES : [category, ...BUY_CATEGORIES];
  const day = otherDay ? "other" : date === today ? "today" : "yesterday";
  // Something already bought. A later date from before can stay.
  const lastDay = later(today, edit?.date ?? "");
  const dateError = !date ? t("needDate") : date > lastDay ? t("needPastDate") : null;

  const submit = () => {
    setTried(true);
    if (!amount || !category || dateError) return false;
    const body: PurchaseInput = { name: savedName(name.trim(), service) || categoryName(category), category, service, date, amount };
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
        onPick={(s) => setCategory((old) => buyCategory(s.category) ?? old)} />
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
        <Field label={t("date")} error={tried ? dateError : null}>
          <TextInput type="date" max={lastDay} value={date} onInput={setDate} />
        </Field>
      )}
    </Form>
  );
}
