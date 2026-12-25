import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../../lib/api";
import { exactMoney, money, month, percent } from "../../lib/format";
import type { Loan, LoanRow } from "../../lib/types";
import { Button, Skeleton } from "../../ui";
import { t } from "./copy";
import { interestAhead, scheduleByYear } from "./logic";

const W = 320;
const H = 120;

/** The balance after every payment. Drag or hover to read a month. */
function BalanceChart({ loan, rows }: { loan: Loan; rows: LoanRow[] }) {
  const now = loan.summary.this_month?.month;
  const [picked, setPicked] = useState<number | null>(null);
  const index = picked ?? Math.max(0, rows.findIndex((r) => r.month === now));
  const row = rows[index]!;
  const x = (i: number) => ((i + 1) / rows.length) * W;
  const y = (balance: number) => H - (balance / loan.principal) * H;
  const line = `M0 ${y(loan.principal)}${rows.map((r, i) => `L${x(i).toFixed(1)} ${y(r.balance).toFixed(1)}`).join("")}`;

  const pick = (e: PointerEvent) => {
    const box = (e.currentTarget as Element).getBoundingClientRect();
    const i = Math.ceil(((e.clientX - box.left) / box.width) * rows.length) - 1;
    setPicked(Math.min(rows.length - 1, Math.max(0, i)));
  };

  return (
    <figure class="costs-chart">
      <figcaption><strong>{money(row.balance)}</strong> {month(row.month)}</figcaption>
      <div class="costs-chart-plot" onPointerDown={pick} onPointerMove={pick} onPointerLeave={() => setPicked(null)}>
        <svg
          viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img"
          aria-label={t("chartLabel", { from: money(loan.principal), to: money(0), month: month(loan.summary.payoff_month) })}
        >
          <path class="costs-chart-area" d={`${line}L${W} ${H}L0 ${H}Z`} />
          <path class="costs-chart-line" d={line} />
        </svg>
        <span class="costs-chart-dot" style={{ left: `${(x(index) / W) * 100}%`, top: `${(y(row.balance) / H) * 100}%` }} />
      </div>
      <div class="costs-chart-axis"><span>{loan.start.slice(0, 4)}</span><span>{loan.summary.payoff_month.slice(0, 4)}</span></div>
    </figure>
  );
}

const FIRST_YEARS = 3;

function Schedule({ rows, now }: { rows: LoanRow[]; now: string }) {
  const [all, setAll] = useState(false);
  const years = scheduleByYear(rows);
  const current = Math.max(0, years.findIndex((y) => y.year === now.slice(0, 4)));
  const list = useRef<HTMLDivElement>(null);
  // The button goes away, so the keyboard continues from the first year that is new.
  useEffect(() => {
    if (all) list.current!.querySelectorAll("summary")[current > 0 ? 0 : FIRST_YEARS]?.focus();
  }, [all]);
  return (
    <div ref={list} class="costs-years">
      {(all ? years : years.slice(current, current + FIRST_YEARS)).map((y) => (
        <details key={y.year}>
          <summary>
            <strong>{y.year}</strong>
            <span>{t("leftAfter", { amount: money(y.balance) })}</span>
            <small>{t("yearSum", { interest: money(y.interest), payoff: money(y.principal) })}</small>
          </summary>
          <table>
            <thead>
              <tr><th scope="col">{t("month")}</th><th scope="col">{t("interest")}</th><th scope="col">{t("payoff")}</th><th scope="col">{t("balanceShort")}</th></tr>
            </thead>
            <tbody>
              {y.rows.map((r) => (
                <tr key={r.month}>
                  <th scope="row">{month(r.month, "short")}</th>
                  <td>{money(r.interest)}</td><td>{money(r.principal)}</td><td>{money(r.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ))}
      {!all && years.length > FIRST_YEARS && (
        <Button variant="quiet" onClick={() => setAll(true)}>{t("allYears", { count: years.length })}</Button>
      )}
    </div>
  );
}

function InterestBar({ label, amount, max }: { label: string; amount: number; max: number }) {
  return (
    <div class="costs-year-bar">
      <span>{label}</span>
      <span class="costs-bar"><span style={{ transform: `scaleX(${max ? amount / max : 0})` }} /></span>
      <strong>{money(amount)}</strong>
    </div>
  );
}

function InterestAhead({ by, from, to }: NonNullable<ReturnType<typeof interestAhead>>) {
  const saved = from[1] - to[1];
  const word = saved === 0 ? "same" : saved > 0 ? "less" : "more";
  return (
    <section class="costs-block">
      <h3>{t(by === "year" ? "interestYears" : "interestMonths")}</h3>
      {[from, to].map(([when, amount]) => (
        <InterestBar key={when} label={by === "year" ? when : month(when)} amount={amount} max={Math.max(from[1], to[1])} />
      ))}
      <p>{t(by === "year" ? word : `${word}Month`, { amount: money(Math.abs(saved)) })}</p>
    </section>
  );
}

export function LoanDetail({ loan, now }: { loan: Loan; now: string }) {
  const [rows, setRows] = useState<LoanRow[] | "failed" | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let current = true;
    api.get<{ rows: LoanRow[] }>(`/api/loans/${loan.id}/schedule`).then(
      (r) => current && setRows(r.rows),
      () => current && setRows("failed"),
    );
    return () => { current = false; };
  }, [loan, tries]);

  const s = loan.summary;
  const paidShare = loan.principal ? Math.min(1, s.paid_off / loan.principal) : 1;
  const ahead = interestAhead(loan, Array.isArray(rows) ? rows : [], now);

  return (
    <>
      <div class="costs-figure"><strong style={{ "--chars": money(s.balance).length }}>{money(s.balance)}</strong><span>{t("balance")}</span></div>
      <div class="costs-progress">
        <div class="costs-bar" aria-hidden="true"><span style={{ transform: `scaleX(${paidShare})` }} /></div>
        <p>{percent(Math.round(paidShare * 10000))} · {t("paid", { amount: money(s.paid_off), total: money(loan.principal) })}</p>
      </div>

      <section class="costs-block">
        <h3>{t("thisMonth")}{s.this_month && <strong>{exactMoney(s.this_month.payment)}</strong>}</h3>
        {s.this_month ? (
          <>
            <div class="costs-split" aria-hidden="true">
              <span style={{ flexGrow: s.this_month.interest }} />
              <span style={{ flexGrow: s.this_month.principal }} />
            </div>
            <dl class="costs-split-text">
              <div><dt>{t("interest")}</dt><dd>{exactMoney(s.this_month.interest)}</dd><dd>{t("interestHelp")}</dd></div>
              <div><dt>{t("payoff")}</dt><dd>{exactMoney(s.this_month.principal)}</dd><dd>{t("payoffHelp")}</dd></div>
            </dl>
          </>
        ) : <p>{t("noPayment")}</p>}
      </section>

      {ahead && <InterestAhead {...ahead} />}

      <dl class="costs-facts">
        <div><dt>{t("done")}</dt><dd>{month(s.payoff_month)}</dd></div>
        <div><dt>{t("totalInterest")}</dt><dd>{money(s.total_interest)}</dd></div>
      </dl>

      {rows === null && <Skeleton height="180px" />}
      {rows === "failed" && (
        <div class="costs-block">
          <p role="alert">{t("scheduleFail")}</p>
          <Button variant="quiet" onClick={() => { setRows(null); setTries(tries + 1); }}>{t("retry")}</Button>
        </div>
      )}
      {Array.isArray(rows) && rows.length > 0 && (
        <>
          <section class="costs-block"><h3>{t("shrinking")}</h3><BalanceChart loan={loan} rows={rows} /></section>
          <section class="costs-block"><h3>{t("schedule")}</h3><Schedule rows={rows} now={now} /></section>
        </>
      )}
    </>
  );
}
