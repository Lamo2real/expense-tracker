import { useState } from "preact/hooks";
import { compact, serviceNamed } from "../../data/services";
import { Field, Icon, ServiceLogo, TextInput } from "../../ui";
import { t } from "./copy";

/** Shown first, in this order, when they can be connected. */
const COMMON = ["Swedbank", "SEB", "Nordea", "Handelsbanken", "Länsförsäkringar Bank", "ICA Banken", "Skandia", "Danske Bank", "Revolut", "Klarna"];

export function sortBanks(banks: string[], query: string): string[] {
  const place = (bank: string) => COMMON.indexOf(bank) + 1 || COMMON.length + 1;
  const wanted = compact(query);
  return banks.filter((bank) => compact(bank).includes(wanted)).sort((a, b) => place(a) - place(b) || a.localeCompare(b, "sv"));
}

const logoOf = (bank: string) => (serviceNamed(bank) ?? serviceNamed(bank.replace(/ (?:bank|sverige)$/i, "")))?.id ?? null;

export interface ChoicesProps { banks: string[]; busy: string | null; onChoose: (bank: string) => void }

export function Choices({ banks, busy, onChoose }: ChoicesProps) {
  const [query, setQuery] = useState("");
  const shown = sortBanks(banks, query);
  return (
    <>
      <Field label={t("search")}><TextInput value={query} onInput={setQuery} autocomplete="off" /></Field>
      {shown.length === 0 && <p role="status">{t("none")}</p>}
      <ul class="profile-bank-choices">
        {shown.map((bank) => (
          <li key={bank}>
            <button type="button" disabled={busy !== null} aria-busy={busy === bank} onClick={() => onChoose(bank)}>
              <ServiceLogo service={logoOf(bank)} name={bank} category="loans" size={40} />
              <span>{busy === bank ? t("opening", { bank }) : bank}</span>
              <Icon name="chevron-right" size={20} />
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
