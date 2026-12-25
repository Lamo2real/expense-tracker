import { categoryName, day, exactMoney, money, month } from "../../lib/format";
import { ServiceLogo } from "../../ui";
import { t } from "./copy";
import { isOver, monthlyShare, priceMonth, termsAt, type Cost } from "./logic";

/** What the row says: a line under the name, the amount, and a line under the amount. */
function describe(cost: Cost, now: string): { note: string; amount: number | null; aside: string | null } {
  // A cost without a name of its own is called what its category is called: say it once.
  const category = categoryName(cost.kind === "loan" ? "loans" : cost.item.category);
  const kind = category === cost.item.name ? "" : category;
  if (cost.kind === "purchase") {
    const note = [day(cost.item.date, "short"), kind].filter(Boolean).join(" · ");
    return { note, amount: cost.item.amount, aside: null };
  }
  const start = cost.item.start.slice(0, 7);
  const upcoming = start > now ? t("starts", { month: month(start, "long") }) : null;
  if (cost.kind === "loan") {
    const { balance, this_month, payoff_month } = cost.item.summary;
    const note = balance === 0 ? `${t("paidOff")} ${month(payoff_month, "long")}` : upcoming ?? t("left", { amount: money(balance) });
    return { note, amount: this_month?.payment ?? null, aside: null };
  }
  const r = cost.item;
  const end = r.end?.slice(0, 7);
  const { amount, every } = termsAt(r, priceMonth(r, now));
  const ending = end && t(isOver(cost, now) ? "stoppedAt" : "lastMonth", { month: month(end, "long") });
  return {
    note: ending || upcoming || kind,
    amount,
    aside: every === 1 ? null
      : ending || upcoming ? t(`every${every}`)
      : `${t(`every${every}`)} · ${t("perMonth", { amount: money(monthlyShare(cost, now)) })}`,
  };
}

export function CostRow({ cost, now, onOpen }: { cost: Cost; now: string; onOpen: () => void }) {
  const { note, amount, aside } = describe(cost, now);
  const { name } = cost.item;
  return (
    <li>
      <button type="button" class="costs-row" onClick={onOpen}>
        <ServiceLogo
          service={cost.item.service}
          name={name}
          category={cost.kind === "loan" ? "loans" : cost.item.category}
          size={44}
        />
        <span class="costs-row-name">{name}</span>
        <span class="costs-row-amount">{amount !== null && exactMoney(amount)}</span>
        <span class="costs-row-note">{note}{aside && <span class="costs-row-aside">{aside}</span>}</span>
      </button>
    </li>
  );
}
