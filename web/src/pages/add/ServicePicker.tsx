import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Service } from "../../data/services";
import { categoryName } from "../../lib/format";
import { state } from "../../lib/store";
import type { Category } from "../../lib/types";
import { Field, Icon, ServiceLogo, TextInput } from "../../ui";
import { companyNamed, onlyGuesses, useCompanies } from "./companies";
import { t } from "./copy";
import { HitCount } from "./HitCount";
import type { Picked } from "./Pickers";

const POPULAR = 12;
const RESULTS = 30;
const KINDS_FIRST: Category[] = ["subscriptions"];

export function ServicePicker({ onPick }: { onPick: (picked: Picked) => void }) {
  const form = useRef<HTMLFormElement>(null);
  const [query, setQuery] = useState("");
  const name = query.trim();
  const { found, live, waiting, looking } = useCompanies(name, KINDS_FIRST);
  const shown = [...found.slice(0, name ? RESULTS : POPULAR), ...live];
  const have = new Set(state.value?.recurring.filter((r) => !r.end).map((r) => r.service));
  // Always a subscription, also from a gym or a shop: that is where the person will look for it.
  const pick = (s: Service) => onPick({ name: s.name, category: "subscriptions", service: s.id });
  const pickOwn = () => {
    const company = companyNamed(name, KINDS_FIRST);
    if (company) pick(company);
    else onPick({ name, category: "subscriptions", service: null });
  };

  // First when the companies are only guesses, or it would be out of sight below them. It stays put until the next hits are here.
  const ownFirst = useRef(false);
  if (!waiting) ownFirst.current = name !== "" && onlyGuesses(name, found);
  const own = (
    <li key="own">
      <button type="button" class="add-service" onClick={pickOwn}>
        <span class="add-own"><Icon name="plus" /></span>
        <span class="add-service-text add-service-name">{name ? t("ownNamed", { name }) : t("own")}</span>
      </button>
    </li>
  );

  useLayoutEffect(() => form.current!.querySelector("input")!.focus(), []);

  return (
    <form ref={form} class="add-search" role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name) return;
        // A hit may be a guess, so only the exact name is taken at once. Otherwise the person chooses in the list.
        if (companyNamed(name, KINDS_FIRST) || (shown.length === 0 && !waiting)) pickOwn();
        else form.current!.querySelector<HTMLElement>(".add-service")?.focus();
      }}>
      <Field label={t("search")}>
        <TextInput value={query} onInput={setQuery} type="search" enterkeyhint="search" autocomplete="off" autocorrect="off"
          spellcheck={false} maxLength={60} placeholder={t("searchHint")} />
      </Field>
      <p class={shown.length || waiting ? "field-label" : "add-none"}>
        {shown.length || waiting ? t(name ? "results" : "popular") : t(looking ? "looking" : "none", { name })}
      </p>
      <HitCount count={name && !waiting && (shown.length || !looking) ? shown.length : null} />
      <ul class="add-services">
        {ownFirst.current && own}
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
        {!ownFirst.current && own}
      </ul>
    </form>
  );
}
