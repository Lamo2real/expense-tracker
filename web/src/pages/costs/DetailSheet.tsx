import { useState } from "preact/hooks";
import { api, ApiFail } from "../../lib/api";
import { today } from "../../lib/date";
import { categoryName, day, exactMoney, money, month } from "../../lib/format";
import { mutate, session } from "../../lib/store";
import type { Loan, Purchase, Recurring } from "../../lib/types";
import { Button, ConfirmSheet, MonthSelect, ServiceLogo, Sheet, toast, toastFail } from "../../ui";
import { addOpen } from "../add/open";
import { t } from "./copy";
import { LoanDetail } from "./LoanDetail";
import { monthlyShare, nextPaymentFrom, priceMonth, termsAt, type Cost } from "./logic";
import "./detail.css";

const pathOf = (cost: Cost) =>
  `/api/${cost.kind === "loan" ? "loans" : cost.kind === "purchase" ? "purchases" : "recurring"}/${cost.item.id}`;

/** Runs a change and tells the person if it failed. */
async function attempt(change: () => Promise<unknown>): Promise<boolean> {
  try {
    await mutate(change);
    return true;
  } catch (error) {
    toastFail(t(error instanceof ApiFail && error.status === 404 ? "gone" : "failed"));
    return false;
  }
}

/** A purchase is deleted without a question, so its undo is offered again until it works. The same id, so that it never becomes two. */
export function toastRemoved(cost: Cost) {
  const message = t("removed", { name: cost.item.name });
  if (cost.kind !== "purchase") return toast(message);
  const undo = () => {
    mutate(() => api.post("/api/purchases", cost.item)).catch(() => {
      if (session.value === "in") toastFail(t("failed"), { undo }); // not to someone who has signed out meanwhile
    });
  };
  toast(message, { undo });
}

function RecurringDetail({ cost, now }: { cost: Extract<Cost, { item: Recurring }>; now: string }) {
  const r = cost.item;
  const next = nextPaymentFrom(r, today.value);
  const share = monthlyShare(cost, now);
  const at = priceMonth(r, now);
  const terms = termsAt(r, at);
  const amount = exactMoney(terms.amount);
  const prices = r.prices.filter((p) => !r.end || p.from.slice(0, 7) <= r.end.slice(0, 7)); // later ones are never paid
  const mixed = prices.some((p) => p.every !== terms.every);
  const current = at < now ? -1 : prices.findLastIndex((p) => p.from.slice(0, 7) <= now);
  return (
    <>
      <div class="costs-figure">
        <strong style={{ "--chars": amount.length }}>{amount}</strong>
        <span>{t(`every${terms.every}`)}{terms.every > 1 && share > 0 && ` · ${t("perMonth", { amount: money(share) })}`}</span>
      </div>
      <dl class="costs-facts">
        {next && <div><dt>{t("next")}</dt><dd>{day(next, "long")}</dd></div>}
        <div><dt>{t("since")}</dt><dd>{day(r.start, "long")}</dd></div>
        <div><dt>{t("kind")}</dt><dd>{categoryName(r.category)}</dd></div>
      </dl>
      <section class="costs-block">
        <h3>{t("prices")}</h3>
        {prices.length < 2 ? <p>{t("priceSame")}</p> : (
          <ol class="costs-prices">
            {prices.map((p, i) => {
              const before = prices[i - 1];
              const change = before?.every === p.every ? p.amount - before.amount : 0;
              const from = p.from.slice(0, 7);
              return (
                <li key={p.from} class={i === current ? "costs-prices-now" : undefined}>
                  <span>
                    {month(from, "long")}
                    {i === current && ` · ${t("pricesNow")}`}
                    {from > now && ` · ${t("pricesLater")}`}
                    {mixed && ` · ${t(`every${p.every}`)}`}
                  </span>
                  <span>
                    {change !== 0 && <small>{change > 0 ? "+" : "−"}{exactMoney(Math.abs(change))}</small>}
                    {exactMoney(p.amount)}
                  </span>
                </li>
              );
            }).reverse()}
          </ol>
        )}
      </section>
    </>
  );
}

const YEARS_AHEAD = 2; // enough for any notice period

/** The last month can be another one: it was stopped long ago, or there are months of notice. */
function LastMonth({ start, end, now, busy, onSave }: {
  start: string; end: string; now: string; busy: boolean; onSave: (month: string) => void;
}) {
  const [chosen, setChosen] = useState(end);
  return (
    <div class="costs-last">
      <MonthSelect label={t("lastPaid")} value={chosen} onChange={setChosen} min={start}
        years={Number(now.slice(0, 4)) + YEARS_AHEAD - Number(start.slice(0, 4))} />
      <Button variant="quiet" busy={busy && chosen !== end} disabled={chosen === end} onClick={() => onSave(chosen)}>{t("save")}</Button>
    </div>
  );
}

export function DetailSheet({ cost, now, onClose }: { cost: Cost | null; now: string; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<Cost | null>(null);

  const name = cost?.item.name ?? "";
  const recurring = cost && cost.kind !== "loan" && cost.kind !== "purchase" ? cost.item : null;

  const ends = recurring?.end?.slice(0, 7);
  // One that has not begun has nothing to stop, only to remove.
  const canStop = recurring && (ends || recurring.start.slice(0, 7) <= now);
  const action = !ends ? "stop" : ends < now ? "resume" : "cancelStop";

  const edit = () => {
    if (!cost) return;
    onClose();
    addOpen.value = { kind: cost.kind, edit: cost.item as Recurring | Loan | Purchase };
  };

  const setRunning = async (r: Recurring, run: boolean) => {
    const resume = () => api.post(`/api/recurring/${r.id}/resume`);
    const stop = () => api.post(`/api/recurring/${r.id}/stop`, { month: r.end?.slice(0, 7) ?? now, undo: run });
    setBusy(true);
    const ok = await attempt(run ? resume : stop);
    setBusy(false);
    if (!ok) return;
    onClose(); // nothing outside an open sheet can be pressed, and that includes the toast's undo
    toast(t(run ? "resumed" : "stopped", { name: r.name }), { undo: () => void attempt(run ? stop : resume) });
  };

  const moveEnd = async (r: Recurring, last: string) => {
    setBusy(true);
    const ok = await attempt(() => api.post(`/api/recurring/${r.id}/stop`, { month: last }));
    setBusy(false);
    if (!ok) return;
    onClose();
    toast(t("lastMonth", { month: month(last, "long") }));
  };

  const remove = async (target: Cost) => {
    setBusy(true);
    const ok = await attempt(() => api.del(pathOf(target)));
    setBusy(false);
    if (!ok) return;
    onClose();
    toastRemoved(target);
  };

  return (
    <>
      <Sheet open={cost !== null && confirming === null} onClose={onClose} title={name}>
        {cost && (
          <div class="costs-detail">
            <ServiceLogo
              service={cost.item.service}
              name={name}
              category={cost.kind === "loan" ? "loans" : cost.item.category}
              size={56}
            />
            {cost.kind === "loan" && <LoanDetail key={cost.item.id} loan={cost.item} now={now} />}
            {cost.kind === "purchase" && (
              <>
                <div class="costs-figure">
                  <strong style={{ "--chars": exactMoney(cost.item.amount).length }}>{exactMoney(cost.item.amount)}</strong>
                </div>
                <dl class="costs-facts">
                  <div><dt>{t("bought")}</dt><dd>{day(cost.item.date, "long")}</dd></div>
                  <div><dt>{t("kind")}</dt><dd>{categoryName(cost.item.category)}</dd></div>
                </dl>
              </>
            )}
            {(cost.kind === "bill" || cost.kind === "subscription") && <RecurringDetail cost={cost} now={now} />}
            {recurring && ends && (
              <LastMonth key={`${recurring.id} ${ends}`} start={recurring.start.slice(0, 7)} end={ends} now={now} busy={busy}
                onSave={(last) => void moveEnd(recurring, last)} />
            )}

            <div class="costs-actions">
              <Button variant="cta" full icon="edit" onClick={edit} disabled={busy}>{t("edit")}</Button>
              {canStop && (
                <Button variant="quiet" icon={recurring.end ? "play" : "pause"} busy={busy} onClick={() => void setRunning(recurring, recurring.end !== null)}>
                  {t(action)}
                </Button>
              )}
              <Button
                variant="danger"
                icon="trash"
                busy={busy && cost.kind === "purchase"}
                disabled={busy && cost.kind !== "purchase"}
                onClick={() => (cost.kind === "purchase" ? void remove(cost) : setConfirming(cost))}
              >
                {t("remove")}
              </Button>
            </div>
            <div class="costs-help">
              {canStop && <p>{t(`${action}Help`, { month: month(ends ?? now, "long") })}</p>}
              {cost.kind === "loan" && <p>{t("loanEndHelp")}</p>}
              <p>
                {cost.kind === "purchase"
                  ? t("removePurchaseHelp", { month: month(cost.item.date.slice(0, 7), "long") })
                  : t("removeHelp")}
              </p>
            </div>
          </div>
        )}
      </Sheet>
      <ConfirmSheet
        open={confirming !== null}
        onClose={() => setConfirming(null)}
        onConfirm={async () => {
          if (confirming) await remove(confirming);
          setConfirming(null);
        }}
        title={t("confirmTitle", { name: confirming?.item.name ?? "" })}
        text={t(confirming && confirming.kind !== "loan" && confirming.kind !== "purchase" && !confirming.item.end
          && confirming.item.start.slice(0, 7) <= now ? "confirmText" : "confirmTextOver")}
        confirmLabel={t("remove")}
      />
    </>
  );
}
