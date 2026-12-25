import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { api } from "../lib/api";
import { today } from "../lib/date";
import { day } from "../lib/format";
import { t as common } from "../lib/i18n";
import { go, Link } from "../lib/router";
import { failed as failSound } from "../lib/sound";
import { me, state } from "../lib/store";
import type { OwnerStats as Stats } from "../lib/types";
import { Button, Empty, Icon, Skeleton } from "../ui";
import { number, startMonth, t } from "./ownerstats/copy";
import { Details, More } from "./ownerstats/Details";
import { firstChoice, inSpan, lastFinished, SHORT_SPAN, type Span, type View } from "./ownerstats/logic";
import { OwnerChart } from "./ownerstats/OwnerChart";
import { StatsTabs } from "./stats/Tabs";
import "./Stats.css"; // the look both statistics pages share
import "./OwnerStats.css";

const amount = (n: number) => {
  const text = number(n);
  return <p class="stats-amount" style={{ "--chars": Math.max(text.length, 4) }}>{text}</p>;
};

function Figures({ stats }: { stats: Stats }) {
  const { people, waiting, paused, months } = stats;
  const last = lastFinished(months);
  const others = [
    waiting > 0 && t("waiting", { n: number(waiting) }),
    paused > 0 && t(paused === 1 ? "pausedOne" : "paused", { n: number(paused) }),
  ].filter(Boolean);
  return (
    <div class="stats-figures">
      <Link class="stats-figure stats-figure-main owner-people" href="/people">
        <h2>{t("people")}<Icon name="chevron-right" size={20} /></h2>
        {amount(people)}
        <p class="stats-note">{others.length > 0 ? others.join(", ") : t("notCounted")}</p>
      </Link>
      <section class="stats-figure">
        <h2>{t("newNow")}</h2>
        {amount(months.at(-1)!.joined)}
        <p class="stats-note">
          {last ? t("monthCount", { month: startMonth(last.month, "name"), n: number(last.joined) }) : t("since", { date: day(stats.since, "long") })}
        </p>
      </section>
    </div>
  );
}

function Pick<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: [T, string][]; onChange: (value: T) => void;
}) {
  return (
    <div class="stats-time" role="group" aria-label={label}>
      {options.map(([option, text]) => (
        <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)}>{text}</button>
      ))}
    </div>
  );
}

function Numbers({ stats }: { stats: Stats }) {
  const [view, setView] = useState<View>("new");
  const [span, setSpan] = useState<Span>("6");
  const [chosen, setChosen] = useState<string | null>(null);

  const months = inSpan(stats.months, span);
  const selected = months.some((m) => m.month === chosen) ? chosen! : firstChoice(months, view);

  return (
    <>
      <Figures stats={stats} />
      <div class="stats-filters owner-filters">
        <Pick label={t("show")} value={view} onChange={setView} options={[["new", t("new")], ["using", t("using")]]} />
        {stats.months.length > SHORT_SPAN && (
          <Pick label={t("time")} value={span} onChange={setSpan}
            options={[["6", t("months", { n: 6 })], ["12", t("months", { n: 12 })], ["all", t("all")]]} />
        )}
      </div>
      <div class="stats-main">
        {stats.months.length > 1 ? (
          <OwnerChart months={months} current={stats.months.at(-1)!.month} view={view} selected={selected} onSelect={setChosen} />
        ) : (
          <section>
            <h2>{t(view === "new" ? "newChart" : "usingChart")}</h2>
            <p class="stats-quiet">{t("oneMonth")}</p>
          </section>
        )}
        <Details stats={stats} />
      </div>
      <More stats={stats} />
    </>
  );
}

function Loading() {
  return (
    <div class="stats-body">
      <div class="stats-figures"><Skeleton height="172px" /><Skeleton height="172px" /></div>
      <Skeleton height="48px" />
      <div class="stats-main"><Skeleton height="320px" /><Skeleton height="320px" /></div>
    </div>
  );
}

function Page() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(true);
  const [attempt, setAttempt] = useState(0);

  // Fetched again when a new day begins, because a new month may have, and when the shell has heard of the new month:
  // around midnight the server can be a little behind. Kept only here, never on the device.
  useEffect(() => {
    let stale = false;
    setBusy(true);
    api.get<Stats>("/api/owner/stats").then(
      (next) => { if (!stale) setStats(next); },
      () => {
        if (stale) return;
        setFailed(true);
        if (attempt > 0) failSound(); // the person pressed "Try again"
      },
    ).then(() => { if (!stale) setBusy(false); });
    return () => { stale = true; };
  }, [attempt, today.value, state.value?.overview.current_month]);

  let content: ComponentChildren;
  if (stats && stats.people + stats.waiting + stats.paused === 0) {
    content = (
      <Empty icon="people" title={t("emptyTitle")} text={t("emptyText")}
        action={<Button variant="cta" onClick={() => go("/people")}>{t("invite")}</Button>} />
    );
  } else if (stats) {
    content = <Numbers stats={stats} />;
  } else if (failed) {
    content = (
      <Empty icon="globe" title={t("errorTitle")} text={t("errorText")}
        action={<Button busy={busy} onClick={() => setAttempt(attempt + 1)}>{common("retry")}</Button>} />
    );
  } else {
    content = <Loading />;
  }

  return (
    <div class="stats">
      <header class="stats-head"><h1>{t("title")}</h1></header>
      <StatsTabs />
      <p class="owner-privacy"><Icon name="lock" size={22} /><span>{t("privacy")}</span></p>
      <p class="sr-only" role="status">{stats ? "" : busy ? common("loading") : t("errorTitle")}</p>
      <div class="stats-body">{content}</div>
    </div>
  );
}

/** The shell sends everyone else home; the server refuses them too. */
export default function OwnerStats() {
  return me.value?.role === "owner" ? <Page /> : null;
}
