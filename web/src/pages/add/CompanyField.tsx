import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { rememberBrand, searchServices, serviceById, type Service } from "../../data/services";
import { categoryName } from "../../lib/format";
import { defineCopy } from "../../lib/i18n";
import type { Category } from "../../lib/types";
import { Field, HitCount, ServiceLogo, TextInput } from "../../ui";
import { groupCompanies, nameWith, serviceFor, useCompanies } from "./companies";
import "./companies.css";

const POPULAR = 12; // before anything is typed

const t = defineCopy({
  sv: { best: "Bästa träffar", more: "Fler" },
  en: { best: "Best matches", more: "More" },
});

interface CompanyFieldProps {
  label: string;
  hint?: string;
  error?: string | null;
  autofocus?: boolean;
  name: string;
  service: string | null;
  /** Kinds of companies to put first. */
  kinds: Category[];
  /** Show common companies of these kinds before anything is typed. */
  popular?: boolean;
  suggest?: boolean;
  /** False: a name read from a payment, which can be a friend's, stays on the device until the person changes it. */
  live?: boolean;
  onChange: (name: string, service: string | null) => void;
  onPick?: (service: Service) => void;
}

/** A name that turns into a company with its logo when there is one. */
export function CompanyField({ label, hint, error, autofocus, name, service, kinds, popular, suggest = true, live: mayAsk = true, onChange, onPick }: CompanyFieldProps) {
  useState(() => {
    if (service?.startsWith("app:")) rememberBrand({ id: service, name, category: kinds[0] ?? "other" });
  });
  const [asks, setAsks] = useState(mayAsk);
  const chosen = serviceById(service);
  const typed = suggest && !chosen ? name.trim() : "";
  const { found, live, waiting, looking } = useCompanies(typed, kinds, asks);

  const root = useRef<HTMLDivElement>(null);
  const byKeyboard = useRef(false);
  const press = (s: Service) => {
    byKeyboard.current = root.current!.querySelector(".add-chip:focus-visible") !== null;
    onChange(nameWith(name, s), s.id);
    onPick?.(s);
  };
  const chips = (list: Service[]) => <Chips companies={list} chosen={service} onPress={press} />;
  const groups = typed ? groupCompanies(found) : [];
  const hits = groups.reduce((sum, g) => sum + g.companies.length, live.length);
  const common = suggest && popular && !chosen && !typed
    ? searchServices("", kinds).filter((s) => kinds.includes(s.category)).slice(0, POPULAR) : [];

  // On a phone the keyboard leaves little room, so the field moves up and its companies show below it.
  useLayoutEffect(() => {
    const typing = root.current!.querySelector("input") === document.activeElement;
    if (name && typing && matchMedia("(max-width: 899.98px)").matches) root.current!.scrollIntoView({ block: "start" });
  }, [name, found, live]);

  // The pressed company moves to a list of its own. The keyboard and screen readers follow it there.
  useLayoutEffect(() => {
    if (!byKeyboard.current || document.activeElement !== document.body) return;
    byKeyboard.current = false;
    const find = (selector: string) => root.current!.querySelector<HTMLElement>(selector);
    (find(".add-chip[aria-pressed='true']") ?? find("input"))!.focus({ preventScroll: true });
  }, [service]);

  return (
    <div class="add-company" ref={root}>
      <Field label={label} hint={hint} error={error}>
        <TextInput value={name} onInput={(next) => { setAsks(true); onChange(next, serviceFor(next, service, kinds)); }} maxLength={60}
          autocomplete="off" autocorrect="off" autofocus={autofocus} />
      </Field>
      <HitCount count={typed && !waiting && (hits || !looking) ? hits : null} />
      {suggest && chosen && chips([chosen])}
      {(groups.length > 0 || live.length > 0) && (
        <div class="companies-found">
          {groups.map(({ category, companies }) => (
            <section key={category ?? "best"}>
              {(groups.length > 1 || live.length > 0) && <p class="add-note">{category ? categoryName(category) : t("best")}</p>}
              {chips(companies)}
            </section>
          ))}
          {live.length > 0 && (
            <section key="live">
              {groups.length > 0 && <p class="add-note">{t("more")}</p>}
              {chips(live)}
            </section>
          )}
        </div>
      )}
      {common.length > 0 && <div class="companies-found">{chips(common)}</div>}
    </div>
  );
}

function Chips({ companies, chosen, onPress }: { companies: Service[]; chosen: string | null; onPress: (s: Service) => void }) {
  return (
    <ul class="add-chips">
      {companies.map((s) => (
        <li key={s.id}>
          <button type="button" class="add-chip" aria-pressed={s.id === chosen} onClick={() => onPress(s)}>
            <ServiceLogo service={s.id} name={s.name} category={s.category} size={32} />
            <span>{s.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
