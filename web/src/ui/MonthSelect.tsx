import { useId } from "preact/hooks";
import { month as monthName } from "../lib/format";
import { t } from "./copy";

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
  const pick = (y: string, m: string) => onChange(`${y}-${m}` < min ? min : `${y}-${m}`);

  return (
    <div role="group" aria-labelledby={id}>
      <p id={id} class="field-label">{label}</p>
      <div class="month-select">
        <select class="input" aria-label={t("month")} value={number} onChange={(e) => pick(year, e.currentTarget.value)}>
          {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0")).map((m) => (
            <option key={m} value={m} disabled={`${year}-${m}` < min}>{monthName(`2024-${m}`, "name")}</option>
          ))}
        </select>
        <select class="input" aria-label={t("year")} value={year} onChange={(e) => pick(e.currentTarget.value, number)}>
          {Array.from({ length: to - from + 1 }, (_, i) => String(from + i)).map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>
    </div>
  );
}
