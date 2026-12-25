import { useEffect, useState } from "preact/hooks";
import { api, ApiFail } from "../../lib/api";
import { dayString } from "../../lib/date";
import { money, month } from "../../lib/format";
import type { LoanInput, LoanSummary } from "../../lib/types";
import { Button, Skeleton } from "../../ui";
import { errorText, t } from "./copy";
import { firstMonth, withoutExtra } from "./logic";

const WAIT_MS = 350;

interface Answer { key: string; loan: LoanInput; summary?: LoanSummary; error?: string }

/** Asks the server when typing pauses. The last answer stays on screen until the next one is here. */
export function LoanPreview({ loan }: { loan: LoanInput | null }) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = loan && JSON.stringify({ ...loan, name: "", service: null });

  useEffect(() => {
    if (!loan || !key) return;
    let stale = false;
    const timer = setTimeout(async () => {
      let next: Answer;
      try {
        next = { key, loan, summary: await api.post<LoanSummary>("/api/loans/preview", loan) };
      } catch (fail) {
        next = { key, loan, error: fail instanceof ApiFail ? fail.code : "server_error" };
      }
      if (!stale) setAnswer(next);
    }, WAIT_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [key, attempt]);

  const waiting = key !== null && answer?.key !== key;
  let content;
  if (!loan) {
    content = <p class="add-note">{t("previewEmpty")}</p>;
  } else if (!answer || (waiting && !answer.summary)) {
    content = (
      <div class="add-skeleton">
        <Skeleton width="60%" height="3rem" />
        <Skeleton height="12px" />
        <Skeleton width="80%" />
        <Skeleton width="70%" />
      </div>
    );
  } else if (answer.summary) {
    content = <Plan loan={answer.loan} summary={answer.summary} />;
  } else {
    content = (
      <>
        <p class="add-error">{errorText(answer.error!)}</p>
        {answer.error !== "payment_too_low" && <Button onClick={() => { setAnswer(null); setAttempt((n) => n + 1); }}>{t("retry")}</Button>}
      </>
    );
  }

  return (
    <section class="add-preview" aria-label={t("previewTitle")} aria-live="polite" aria-busy={waiting}>
      <h3>{t("previewTitle")}</h3>
      {content}
    </section>
  );
}

function Plan({ loan, summary }: { loan: LoanInput; summary: LoanSummary }) {
  const first = firstMonth(loan);
  const row = summary.this_month ? withoutExtra(summary.this_month, loan.extras) : { ...first, extra: 0 };
  const started = summary.this_month !== null && loan.start.slice(0, 7) < dayString().slice(0, 7);

  let change = t("stays");
  if (loan.rates.length > 1) change = t(loan.method === "fixed" ? "staysMixed" : "changes");
  else if (row.interest === 0) change = t("noInterest");
  else if (loan.method === "straight") {
    change = first.shrink >= 100 ? t("shrinks", { amount: money(first.shrink) }) : t("shrinksLittle");
  }

  return (
    <>
      <div>
        <p class="add-note">{t(started ? "thisMonth" : "firstPayment")}</p>
        <p class="add-big num">{money(row.payment)}</p>
        {row.extra > 0 && <p class="add-note">{t("withExtra", { amount: money(row.extra) })}</p>}
      </div>
      <div class="add-split" aria-hidden="true">
        <span class="add-split-interest" style={{ flexGrow: row.interest }} />
        <span class="add-split-loan" style={{ flexGrow: row.principal }} />
      </div>
      <ul class="add-parts">
        <li><span class="add-dot add-split-interest" /><span><b class="num">{money(row.interest)}</b> {t("partInterest")}</span></li>
        <li><span class="add-dot add-split-loan" /><span><b class="num">{money(row.principal)}</b> {t("partLoan")}</span></li>
      </ul>
      <p>{change}</p>
      <dl class="add-facts">
        <div><dt>{t("done")}</dt><dd>{month(summary.payoff_month, "long")}</dd></div>
        <div><dt>{t("totalInterest")}</dt><dd class="num">{money(summary.total_interest)}</dd></div>
      </dl>
    </>
  );
}
