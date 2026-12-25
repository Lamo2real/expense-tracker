import { useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import { rememberBrand, serviceById } from "../../data/services";
import { dayString } from "../../lib/date";
import { categoryName } from "../../lib/format";
import { state } from "../../lib/store";
import type { Category, Purchase, PurchaseInput } from "../../lib/types";
import { Choice, Field, MoneyInput, ServiceLogo, TextInput } from "../../ui";
import { savedName } from "./companies";
import { CompanyField } from "./CompanyField";
import { t } from "./copy";
import { Form, useSave } from "./form";
import { againAmount, BUY_CATEGORIES, buyCategory, goodYear, later, oftenBought, sameThing } from "./logic";
import type { Draft } from "./open";

export function PurchaseForm({ edit, draft }: { edit?: Purchase; draft?: Draft }) {
  const from = edit ?? draft;
  const today = dayString();
  const yesterday = dayString(-1);

  const [amount, setAmount] = useState<number | null>(from?.amount ?? null);
  const [byHand, setByHand] = useState<number | null>(null);
  const [again, setAgain] = useState<Purchase | null>(null);
  const [chosen, setCategory] = useState<Category | null>(from?.category ?? null);
  const [date, setDate] = useState(from?.date ?? today);
  const [otherDay, setOtherDay] = useState(date !== today && date !== yesterday);
  const [name, setName] = useState(from?.name ?? "");
  const [service, setService] = useState(from?.service ?? null);
  // Until a tile is pressed, the company says what was bought.
  const category = chosen ?? buyCategory(serviceById(service)?.category);
  const [tried, setTried] = useState(false);
  const { save, busy, error } = useSave(draft?.waiting);

  const categories = !category || BUY_CATEGORIES.includes(category) ? BUY_CATEGORIES : [category, ...BUY_CATEGORIES];
  const day = otherDay ? "other" : date === today ? "today" : "yesterday";
  // Something already bought. A later date from before can stay.
  const lastDay = later(today, edit?.date ?? "");
  const dateError = !date ? t("needDate") : date > lastDay ? t("needPastDate") : !goodYear(date) ? t("needYear") : null;

  const finalName = savedName(name.trim(), service) || (category ? categoryName(category) : "");
  const often = from ? [] : oftenBought(state.value?.purchases ?? [], dayString(-90));
  const pressed = again && sameThing({ name: finalName, service }) === sameThing(again) ? sameThing(again) : null;

  const repeat = (p: Purchase) => {
    if (p.service?.startsWith("app:")) rememberBrand({ id: p.service, name: p.name, category: p.category });
    setAgain({ ...p }); // a copy, so that a second tap selects the amount again
    setAmount(againAmount(byHand, p));
    setName(p.name === categoryName(p.category) ? "" : p.name); // that name only says the category, which may still change
    setService(p.service);
    setCategory(p.category);
  };
  const amountField = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (again) amountField.current!.querySelector("input")!.select();
  }, [again]);

  const submit = () => {
    setTried(true);
    if (!amount || !category || dateError) return false;
    const body: PurchaseInput = { name: finalName, category, service, date, amount };
    save({ path: "/api/purchases", id: edit?.id, body, name: body.name });
    return true;
  };

  return (
    <Form onSubmit={submit} busy={busy} error={error} label={t(edit ? "save" : "add")}>
      <div ref={amountField}>
        <Field label={t("amount")} hint={draft?.note} error={tried && !amount ? t("needAmount") : null}>
          <MoneyInput value={amount} onInput={(next) => { setAmount(next); setByHand(next); }} autofocus={!from?.amount} />
        </Field>
      </div>
      {often.length > 0 && <BuyAgain often={often} pressed={pressed} onPress={repeat} />}
      <Choice label={t("bought")} value={category} onChange={setCategory} error={tried && !category ? t("needKind") : null}
        options={categories.map((value) => ({ value, label: categoryName(value), icon: value }))} />
      <CompanyField label={t("boughtOptional")} name={name} service={service} kinds={category ? [category] : []} popular live={!from}
        suggest={service !== null || !pressed}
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

interface BuyAgainProps { often: Purchase[]; pressed: string | null; onPress: (purchase: Purchase) => void }

/** Fills in the form with something bought before. The person still adds it. */
function BuyAgain({ often, pressed, onPress }: BuyAgainProps) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id}>
      <p id={id} class="field-label add-label">{t("again")}</p>
      <ul class="add-chips add-again">
        {often.map((p) => (
          <li key={sameThing(p)}>
            <button type="button" class="add-chip" aria-pressed={sameThing(p) === pressed} onClick={() => onPress(p)}>
              <ServiceLogo service={p.service} name={p.name} category={p.category} size={32} />
              <span>{p.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
