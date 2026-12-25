import { useRef, useState } from "preact/hooks";
import { month as monthName } from "../../lib/format";
import type { OwnerMonth } from "../../lib/types";
import { Icon } from "../../ui";
import { barAfterKey, column, useSize } from "../stats/plot";
import { between, number, startMonth, t } from "./copy";
import { barTotal, parts, SHORT_SPAN, using, type View } from "./logic";

const LABELS = 2.25; // rem, room for the month names under the bars
const TOP = 1.75; // rem, room for the words "so far" above them
const GAP = 2;
const LOWEST = 2; // one person is still seen among many
const LOCK = 20;
const YEAR = 12; // with more bars than this, every month name does not fit, and the years are shown
const SO_FAR = 7; // rem, a year this close to the end would run into the words "so far"

interface OwnerChartProps {
  months: OwnerMonth[];
  /** This month, which is not over. */
  current: string;
  view: View;
  selected: string;
  onSelect: (month: string) => void;
}

/** What a month says in words: a number, two numbers, or why there is none. */
function answer(month: OwnerMonth, view: View): string {
  if (view === "new") return number(month.joined);
  const people = using(month);
  return typeof people === "string" ? t(people) : between(people);
}

export function OwnerChart({ months, current, view, selected, onSelect }: OwnerChartProps) {
  const { ref, width, height, rem } = useSize();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const [pointed, setPointed] = useState<string | null>(null);

  const chosen = months.findIndex((m) => m.month === selected);
  const shown = months.find((m) => m.month === pointed) ?? months[chosen]!;
  const locked = view === "using" && typeof shown.returning === "string";
  const nameOf = (month: string) => (month === current ? `${startMonth(month, "long")}, ${t("soFar")}` : startMonth(month, "long"));

  const slot = width / months.length;
  const thick = Math.min(44, slot * 0.62);
  const top = TOP * rem;
  const foot = height - LABELS * rem;
  const scale = Math.max(0, foot - top) / Math.max(1, ...months.map((m) => barTotal(m, view)));
  const lock = Math.min(LOCK, slot);

  const move = (event: KeyboardEvent, index: number) => {
    const next = barAfterKey(event.key, index, months.length - 1);
    if (next === undefined) return;
    event.preventDefault();
    buttons.current[next]?.focus();
  };

  // With many months a bar is narrower than a finger, so sliding over them moves the choice.
  const slide = (event: PointerEvent) => {
    if (event.pointerType !== "touch") return;
    const index = Math.floor((event.clientX - ref.current!.getBoundingClientRect().left) / slot);
    onSelect(months[Math.min(months.length - 1, Math.max(0, index))]!.month);
  };

  const title = t(view === "new" ? "newChart" : "usingChart");
  const many = months.length > YEAR;
  const labels = many ? "owner-many" : months.length <= SHORT_SPAN ? "owner-names" : "";
  return (
    <section class={`stats-chart owner-chart ${labels}`} aria-labelledby="owner-chart-title">
      <h2 id="owner-chart-title">{title}</h2>
      <div class="stats-readout owner-readout">
        <p class="stats-readout-total">
          <span>{nameOf(shown.month)}</span>
          {!locked && <strong>{answer(shown, view)}</strong>}
        </p>
        {locked && <p class="owner-locked"><Icon name="lock" size={20} />{answer(shown, view)}</p>}
        {view === "using" && typeof shown.returning !== "string" && (
          <ul>
            <li><i class="stats-key stats-key-fixed" />{t("new")} <b>{number(shown.joined)}</b></li>
            <li><i class="stats-key stats-key-purchases" />{t("back")} <b>{between(shown.returning)}</b></li>
          </ul>
        )}
      </div>

      <div class="stats-plot" ref={ref} onPointerLeave={() => setPointed(null)}>
        {width > 0 && (
          <svg width={width} height={height} aria-hidden="true">
            {months.map((m, i) => {
              const x = i * slot + (slot - thick) / 2;
              const pieces = parts(m, view);
              let y = foot;
              return (
                <g key={m.month} class={m.month === current ? "owner-now" : undefined}>
                  {m.month === (pointed ?? selected) && (
                    <rect class="stats-band" x={i * slot} y={top - 8} width={slot} height={Math.max(0, foot - top + 8)} rx={6} />
                  )}
                  {pieces.map(({ part, count }, level) => {
                    const height = Math.max(LOWEST, count * scale);
                    // The two halves of the range belong together, so the gap is only above the new people.
                    const shape = height - (level > 0 && pieces[level - 1]!.part === "new" ? Math.min(GAP, height - LOWEST) : 0);
                    y -= height;
                    return level === pieces.length - 1
                      ? <path key={part} class={`owner-${part}`} d={column(x, y, thick, shape)} />
                      : <rect key={part} class={`owner-${part}`} x={x} y={y} width={thick} height={shape} />;
                  })}
                  {view === "using" && typeof m.returning === "string" && (
                    <g class="owner-lock" transform={`translate(${i * slot + (slot - lock) / 2} ${foot - lock - 8})`}>
                      <Icon name="lock" size={lock} />
                    </g>
                  )}
                </g>
              );
            })}
            {many && months.map((m, i) => m.month.endsWith("-01") && width - i * slot > SO_FAR * rem && (
              <text key={m.month} class="stats-planned-label" x={i * slot} y={0.75 * rem}>{m.month.slice(0, 4)}</text>
            ))}
            <line class="stats-foot" x1={0} x2={width} y1={foot} y2={foot} />
            {view === "new" && <text class="stats-planned-label" x={width - 2} y={0.75 * rem} text-anchor="end">{t("soFar")}</text>}
          </svg>
        )}
        <div class="stats-months" role="group" aria-label={t("chartHelp")} onPointerMove={slide}>
          {months.map((m, i) => (
            <button key={m.month} type="button" ref={(el) => { buttons.current[i] = el; }}
              tabIndex={i === chosen ? 0 : -1} aria-pressed={i === chosen} aria-label={`${nameOf(m.month)}: ${answer(m, view)}`}
              onClick={() => onSelect(m.month)} onKeyDown={(e) => move(e, i)}
              onPointerEnter={(e) => e.pointerType === "mouse" && setPointed(m.month)}
              onFocus={(e) => e.currentTarget.matches(":focus-visible") && setPointed(m.month)}
              onBlur={() => setPointed(null)}>
              <span data-initial={monthName(m.month, "short").charAt(0)}><span>{monthName(m.month, "short")}</span></span>
            </button>
          ))}
        </div>
      </div>

      <details class="stats-table">
        <summary>{t("table")}</summary>
        <div class="stats-table-scroll" role="region" tabIndex={0} aria-label={title}>
          <table>
            <thead>
              <tr>
                <th scope="col">{t("month")}</th><th scope="col">{t("new")}</th>
                {view === "using" && <><th scope="col">{t("back")}</th><th scope="col">{t("total")}</th></>}
              </tr>
            </thead>
            <tbody>
              {months.map((m) => (
                <tr key={m.month}>
                  <th scope="row">{startMonth(m.month, "long")}{m.month === current && <small>{t("soFar")}</small>}</th>
                  <td>{number(m.joined)}</td>
                  {view === "using" && (typeof m.returning === "string"
                    ? <td colSpan={2} class="owner-reason">{t(m.returning)}</td>
                    : <><td>{between(m.returning)}</td><td>{answer(m, view)}</td></>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
