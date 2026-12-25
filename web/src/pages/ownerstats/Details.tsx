import type { ComponentChildren } from "preact";
import { day } from "../../lib/format";
import type { DesktopSystem, OwnerStats } from "../../lib/types";
import { Icon, type IconName } from "../../ui";
import { number, startMonth, t } from "./copy";
import { closedBefore, lastFinished, type Reason, worst } from "./logic";

function Detail({ title, icon, children }: { title: string; icon?: IconName; children: ComponentChildren }) {
  return (
    <section>
      <h2>{title}</h2>
      <div class="owner-detail">
        {icon && <Icon name={icon} />}
        <p>{children}</p>
      </div>
    </section>
  );
}

const Locked = ({ title, reason }: { title: string; reason: Reason | "waitingGroup" }) => <Detail title={title} icon="lock">{t(reason)}</Detail>;

/** The three questions beside the chart. */
export function Details({ stats }: { stats: OwnerStats }) {
  const { started, health } = stats;
  const last = lastFinished(stats.months) ?? stats.months.at(-1)!;
  const back = last.returning;
  const level = worst(health);
  return (
    <div class="owner-details">
      {typeof back === "string" ? <Locked title={t("backTitle")} reason={back} /> : (
        <Detail title={t("backTitle")}>
          {t("backText", { month: startMonth(last.month, "name"), low: number(back.low), high: number(back.high), of: number(back.of) })}
        </Detail>
      )}
      {started ? (
        <Detail title={t("startedTitle")}>
          {t("startedText", { low: number(started.low), high: number(started.high), of: number(started.of) })}
        </Detail>
      ) : <Locked title={t("startedTitle")} reason="waitingGroup" />}
      <Detail title={t("healthTitle")} icon={level === "none" ? "check" : "warning"}>
        {t(level === "none" ? "healthNone" : level === "some" ? "healthSome" : "healthMany")}
        {health.mail !== "none" && ` ${t("healthMail")}`}
        {` ${t("healthAlarm")}`}
      </Detail>
    </div>
  );
}

const systems: [DesktopSystem, string][] = [["mac", "Mac"], ["windows", "Windows"], ["linux", "Linux"]];

export function More({ stats }: { stats: OwnerStats }) {
  const { months, downloads } = stats;
  const closed = closedBefore(months);
  return (
    <details class="stats-more">
      <summary>{t("more")}<Icon name="chevron-down" /></summary>
      <div class="stats-blocks">
        <section class="stats-block">
          <h3>{t("closed")}</h3>
          <p class="stats-block-figure">{number(months.at(-1)!.closed)}</p>
          <p class="stats-quiet">{t("thisMonth")}</p>
          {closed.length > 0 && (
            <ul>
              {closed.map((m) => (
                <li key={m.month} class="owner-row"><span>{startMonth(m.month, "long")}</span><strong>{number(m.closed)}</strong></li>
              ))}
            </ul>
          )}
        </section>
        {systems.some(([system]) => downloads[system] !== null) && (
          <section class="stats-block">
            <h3>{t("downloads")}</h3>
            <ul>
              {systems.map(([system, name]) => {
                const count = downloads[system];
                return (
                  <li key={system} class="owner-row">
                    <span>{name}</span><strong>{count === null ? t("fewDownloads") : t("orMore", { n: number(count) })}</strong>
                  </li>
                );
              })}
            </ul>
            <p class="stats-quiet">{t("noPhones")}</p>
          </section>
        )}
        <section class="stats-block">
          <h3>{t("how")}</h3>
          <p class="stats-quiet">{t("howText", { date: day(stats.since, "long") })}</p>
        </section>
      </div>
    </details>
  );
}
