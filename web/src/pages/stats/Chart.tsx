import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { money, month as monthName } from "../../lib/format";
import { t } from "./copy";
import type { Bar, Kind } from "./logic";

const LABELS = 36; // room for the month names under the bars
const TOP = 28; // room for the word "planned" above them
const GAP = 2;
const LOWEST = 2; // a small amount is still seen

/** A bar with a round top and a flat foot. */
function column(x: number, y: number, width: number, height: number): string {
  const r = Math.min(4, height, width / 2);
  return `M${x} ${y + height}V${y + r}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}V${y + height}z`;
}

function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, ...size };
}

function describe(b: Bar): string {
  const name = b.planned ? `${monthName(b.month)}, ${t("planned").toLowerCase()}` : monthName(b.month);
  const extra = b.extra > 0 ? `, ${t("extra").toLowerCase()} ${money(b.extra)}` : "";
  return `${name}: ${money(b.total)}. ${t("fixed")} ${money(b.fixed)}, ${t("purchases").toLowerCase()} ${money(b.purchases)}${extra}`;
}

interface ChartProps {
  bars: Bar[];
  kind: Kind;
  normal: number | null;
  selected: string | null;
  onSelect: (month: string) => void;
  /** What the numbers above the bars show when no bar is pointed at. */
  period: { name: string; fixed: number; purchases: number; extra: number; total: number };
}

export function Chart({ bars, kind, normal, selected, onSelect, period }: ChartProps) {
  const { ref, width, height } = useSize();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const [pointed, setPointed] = useState<string | null>(null);

  const bar = bars.find((b) => b.month === pointed);
  const shown = bar ? { ...bar, name: monthName(bar.month) } : period;

  const slot = width / bars.length;
  const thick = Math.min(28, slot * 0.62);
  const foot = height - LABELS;
  const scale = Math.max(0, foot - TOP) / Math.max(1, normal ?? 0, ...bars.map((b) => b.total));
  const size = (amount: number) => (amount > 0 ? Math.max(LOWEST, amount * scale) : 0);
  const withExtra = bars.some((b) => b.extra > 0);
  const firstPlanned = bars.findIndex((b) => b.planned);
  // Only one month is a tab stop. The arrow keys reach the others.
  const stop = Math.max(0, bars.findIndex((b) => b.month === selected));

  const move = (event: KeyboardEvent, index: number) => {
    const last = bars.length - 1;
    const next = { ArrowLeft: Math.max(0, index - 1), ArrowRight: Math.min(last, index + 1), Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    buttons.current[next]?.focus();
  };

  return (
    <section class="stats-chart" aria-labelledby="stats-chart-title">
      <h2 id="stats-chart-title">{t("chart")}</h2>
      <div class="stats-readout">
        <p class="stats-readout-total"><span>{shown.name}</span> <strong>{money(shown.total)}</strong></p>
        <ul>
          {kind !== "purchases" && <li><i class="stats-key stats-key-fixed" />{t("fixed")} <b>{money(shown.fixed)}</b></li>}
          {kind !== "fixed" && <li><i class="stats-key stats-key-purchases" />{t("purchases")} <b>{money(shown.purchases)}</b></li>}
          {shown.extra > 0 && <li><i class="stats-key stats-key-extra" />{t("extra")} <b>{money(shown.extra)}</b></li>}
          {normal !== null && <li><i class="stats-key stats-key-normal" />{t("normal")} <b>{money(normal)}</b></li>}
        </ul>
      </div>

      <div class="stats-plot" ref={ref} onPointerLeave={() => setPointed(null)}>
        {width > 0 && (
          <svg width={width} height={height} aria-hidden="true">
            {bars.map((b, i) => {
              const x = i * slot + (slot - thick) / 2;
              const parts = (["fixed", "purchases", "extra"] as const).filter((part) => b[part] > 0);
              let y = foot;
              return (
                <g key={b.month} class={b.planned ? "stats-planned" : undefined}>
                  {b.month === (pointed ?? selected) && (
                    <rect class="stats-band" x={i * slot} y={TOP - 8} width={slot} height={Math.max(0, foot - TOP + 8)} rx={6} />
                  )}
                  {parts.map((part, level) => {
                    const height = size(b[part]);
                    const shape = height - (level > 0 ? Math.min(GAP, height - LOWEST) : 0);
                    y -= height;
                    return level === parts.length - 1
                      ? <path key={part} class={`stats-${part}`} d={column(x, y, thick, shape)} />
                      : <rect key={part} class={`stats-${part}`} x={x} y={y} width={thick} height={shape} />;
                  })}
                </g>
              );
            })}
            <line class="stats-foot" x1={0} x2={width} y1={foot} y2={foot} />
            {normal !== null && <line class="stats-normal" x1={0} x2={width} y1={foot - normal * scale} y2={foot - normal * scale} />}
            {firstPlanned >= 0 && <text class="stats-planned-label" x={width - 2} y={12} text-anchor="end">{t("planned")}</text>}
          </svg>
        )}
        <div class="stats-months" role="group" aria-label={t("chartHelp")}>
          {bars.map((b, i) => (
            <button key={b.month} type="button" ref={(el) => { buttons.current[i] = el; }}
              tabIndex={i === stop ? 0 : -1} aria-pressed={b.month === selected} aria-label={describe(b)}
              onClick={() => onSelect(b.month)} onKeyDown={(e) => move(e, i)}
              onPointerEnter={(e) => e.pointerType === "mouse" && setPointed(b.month)}
              onFocus={(e) => e.currentTarget.matches(":focus-visible") && setPointed(b.month)}
              onBlur={() => setPointed(null)}>
              <span data-initial={monthName(b.month, "short").charAt(0)}><span>{monthName(b.month, "short")}</span></span>
            </button>
          ))}
        </div>
      </div>

      <details class="stats-table">
        <summary>{t("table")}</summary>
        <div class="stats-table-scroll" role="region" tabIndex={0} aria-label={t("chart")}>
          <table>
            <thead>
              <tr><th scope="col">{t("month")}</th><th scope="col">{t("fixed")}</th><th scope="col">{t("purchases")}</th>{withExtra && <th scope="col">{t("extra")}</th>}<th scope="col">{t("total")}</th></tr>
            </thead>
            <tbody>
              {bars.map((b) => (
                <tr key={b.month}>
                  <th scope="row">{monthName(b.month, "short")}{b.planned && <small>{t("planned")}</small>}</th>
                  <td>{money(b.fixed)}</td><td>{money(b.purchases)}</td>{withExtra && <td>{money(b.extra)}</td>}<td>{money(b.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
