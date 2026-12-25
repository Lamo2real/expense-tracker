import type { ComponentChildren } from "preact";
import { categoryName, day, money, month as monthName } from "../../lib/format";
import type { State } from "../../lib/types";
import { Icon, ServiceLogo } from "../../ui";
import { byUse } from "../profile/budgets";
import { t } from "./copy";
import { biggest, type Filter, priceRises, yearlySubscriptions } from "./logic";

function Block({ title, figure, children }: { title: string; figure?: string; children?: ComponentChildren }) {
  return (
    <section class="stats-block">
      <h3>{title}</h3>
      {figure && <p class="stats-block-figure" style={{ "--chars": figure.length }}>{figure}</p>}
      {children}
    </section>
  );
}

export function Item({ name, note, amount, icon }: { name: string; note?: string; amount?: string; icon: ComponentChildren }) {
  return (
    <li class="stats-item">
      {icon}
      <span class="stats-item-text"><span>{name}</span>{note && <small>{note}</small>}</span>
      {amount && <strong>{amount}</strong>}
    </li>
  );
}

interface MoreProps {
  /** Now: income, limits, subscriptions and loans. */
  now: State;
  /** The year on screen. */
  data: State;
  filter: Filter;
  /** null is the whole year. */
  month: string | null;
}

export function More({ now, data, filter, month }: MoreProps) {
  const current = now.overview.current_month;
  const sameYear = data.overview.year === now.overview.year;
  const thisMonth = now.overview.months.find((m) => m.month === current);
  const left = sameYear && now.me.income && thisMonth && !filter.category && filter.kind === "all"
    ? now.me.income - thisMonth.total : null;

  const limitMonth = data.overview.months.find((m) => m.month === (month && month < current ? month : current));
  const limits = sameYear && limitMonth
    ? byUse(now.budgets, limitMonth.by_category).filter((category) => !filter.category || filter.category === category)
    : [];

  const subscriptions = yearlySubscriptions(now.recurring, current);
  const rises = priceRises(now.recurring, current);
  const loans = now.loans.filter((l) => l.summary.balance > 0);
  // A chosen category lists its purchases above. Loans have no such list.
  const listed = filter.category !== null && filter.category !== "loans";
  const purchases = filter.kind === "fixed" || listed ? [] : biggest(data, filter.category, month);

  if (left === null && limits.length + subscriptions.length + rises.length + loans.length + purchases.length === 0) return null;
  const year = Number(current.slice(0, 4));

  return (
    <details class="stats-more">
      <summary>{t("advanced")}<Icon name="chevron-down" /></summary>
      <div class="stats-blocks">
        {left !== null && (
          <Block title={t(left < 0 ? "over" : "left")} figure={money(Math.abs(left))}>
            <p class="stats-quiet">{t(left < 0 ? "overNote" : "leftNote")}</p>
          </Block>
        )}
        {limits.length > 0 && (
          <Block title={t("limits", { month: monthName(limitMonth!.month, "name") })}>
            <ul>
              {limits.map((category) => {
                const limit = now.budgets[category]!;
                const spent = limitMonth!.by_category[category] ?? 0;
                const rest = limit - spent;
                return (
                  <li key={category} class="stats-limit">
                    <Icon name={category} />
                    <span class="stats-item-text">
                      <span>{categoryName(category)}</span>
                      <small>{t("limitOf", { spent: money(spent), limit: money(limit) })}</small>
                    </span>
                    <strong class={rest < 0 ? "stats-over" : undefined}>
                      {t(rest < 0 ? "limitOver" : "limitLeft", { amount: money(Math.abs(rest)) })}
                    </strong>
                    <span class="stats-track"><span style={{ width: `${Math.min(100, (spent / limit) * 100)}%` }} /></span>
                  </li>
                );
              })}
            </ul>
          </Block>
        )}
        {subscriptions.length > 0 && (
          <Block title={t("subscriptions")} figure={money(subscriptions.reduce((sum, s) => sum + s.amount, 0))}>
            <ul>
              {subscriptions.map(({ item, amount }) => (
                <Item key={item.id} icon={<ServiceLogo {...item} size={36} />} name={item.name} amount={money(amount)} />
              ))}
            </ul>
          </Block>
        )}
        {rises.length > 0 && (
          <Block title={t("rises")}>
            <ul>
              {rises.map(({ item, before, after, from }) => (
                <Item key={item.id} icon={<ServiceLogo {...item} size={36} />} name={item.name}
                  note={`${t("rise", { before: money(before), after: money(after) })}. ${t("riseFrom", { month: monthName(from) })}`} />
              ))}
            </ul>
          </Block>
        )}
        {loans.length > 0 && (
          <Block title={t("loans")}>
            {loans.map(({ id, name, service, start, summary }) => (
              <div key={id} class="stats-loan">
                <h4><ServiceLogo service={service} name={name} category="loans" size={36} />{name}</h4>
                <dl>
                  <div><dt>{t("balance")}</dt><dd>{money(summary.balance)}</dd></div>
                  <div><dt>{start.slice(0, 7) > `${year}-01` && start.slice(0, 7) <= current
                    ? t("interestFrom", { year, month: monthName(start.slice(0, 7), "name") }) : t("interest", { year })}</dt><dd>{money(summary.this_year_interest)}</dd></div>
                  <div><dt>{t("interest", { year: year + 1 })}</dt><dd>{money(summary.next_year_interest)}</dd></div>
                  <div><dt>{t("payoff")}</dt><dd>{monthName(summary.payoff_month)}</dd></div>
                </dl>
              </div>
            ))}
          </Block>
        )}
        {purchases.length > 0 && (
          <Block title={t("biggest")}>
            <ul>
              {purchases.map((p) => (
                <Item key={p.id} icon={<ServiceLogo {...p} size={36} />} name={p.name} amount={money(p.amount)}
                  note={day(p.date, "short")} />
              ))}
            </ul>
          </Block>
        )}
      </div>
    </details>
  );
}
