import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Service } from "../../data/services";
import { categoryName } from "../../lib/format";
import { state } from "../../lib/store";
import type { Category } from "../../lib/types";
import { Field, Icon, ServiceLogo, TextInput, type IconName } from "../../ui";
import { companyNamed, useCompanies } from "./companies";
import { t } from "./copy";
import { BILLS, type AddKind } from "./logic";

/** What the person chose before typing a price. An empty name means they must write one. */
export interface Picked { name: string; category: Category; service: string | null }

const KINDS: { kind: AddKind; icon: IconName }[] = [
  { kind: "subscription", icon: "subscriptions" },
  { kind: "bill", icon: "home" },
  { kind: "loan", icon: "loans" },
  { kind: "purchase", icon: "costs" },
];

export function KindPicker({ onPick }: { onPick: (kind: AddKind) => void }) {
  return (
    <ul class="add-kinds">
      {KINDS.map(({ kind, icon }) => (
        <li key={kind}>
          <button type="button" class="add-kind" onClick={() => onPick(kind)}>
            <Icon name={icon} size={36} />
            <span class="add-kind-name">{t(kind)}</span>
            <span class="add-kind-text">{t(`${kind}Text`)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function BillPicker({ onPick }: { onPick: (picked: Picked) => void }) {
  return (
    <ul class="add-bills">
      {BILLS.map(({ id, category }) => (
        <li key={id}>
          <button type="button" class="add-bill"
            onClick={() => onPick({ name: id === "otherBill" ? "" : t(id), category, service: null })}>
            <Icon name={category} size={28} />
            <span>{t(id)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const POPULAR = 12;
const RESULTS = 30;
const KINDS_FIRST: Category[] = ["subscriptions"];

export function ServicePicker({ onPick }: { onPick: (picked: Picked) => void }) {
  const form = useRef<HTMLFormElement>(null);
  const [query, setQuery] = useState("");
  const name = query.trim();
  const { found, live } = useCompanies(name, KINDS_FIRST);
  const shown = [...found.slice(0, name ? RESULTS : POPULAR), ...live];
  const have = new Set(state.value?.recurring.filter((r) => !r.end).map((r) => r.service));
  // Always a subscription, also from a gym or a shop: that is where the person will look for it.
  const pick = (s: Service) => onPick({ name: s.name, category: "subscriptions", service: s.id });
  const pickOwn = () => {
    const company = companyNamed(name, KINDS_FIRST);
    if (company) pick(company);
    else onPick({ name, category: "subscriptions", service: null });
  };

  useLayoutEffect(() => form.current!.querySelector("input")!.focus(), []);

  return (
    <form ref={form} class="add-search" role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name) return;
        // A hit may be a guess, so only the exact name is taken at once. Otherwise the person chooses in the list.
        if (shown.length === 0 || companyNamed(name, KINDS_FIRST)) pickOwn();
        else form.current!.querySelector<HTMLElement>(".add-service")?.focus();
      }}>
      <Field label={t("search")}>
        <TextInput value={query} onInput={setQuery} type="search" enterkeyhint="search" autocomplete="off" autocorrect="off"
          spellcheck={false} maxLength={60} placeholder={t("searchHint")} />
      </Field>
      <p class={shown.length ? "field-label" : "add-none"} role="status">
        {shown.length ? t(name ? "results" : "popular") : t("none", { name })}
      </p>
      <ul class="add-services">
        {shown.map((s) => (
          <li key={s.id}>
            <button type="button" class="add-service" onClick={() => pick(s)}>
              <ServiceLogo service={s.id} name={s.name} category={s.category} />
              <span class="add-service-text">
                <span class="add-service-name">{s.name}</span>
                <span class="add-note">{have.has(s.id) ? t("have") : categoryName(s.category)}</span>
              </span>
            </button>
          </li>
        ))}
        <li>
          <button type="button" class="add-service" onClick={pickOwn}>
            <span class="add-own"><Icon name="plus" /></span>
            <span class="add-service-text add-service-name">{name ? t("ownNamed", { name }) : t("own")}</span>
          </button>
        </li>
      </ul>
    </form>
  );
}
