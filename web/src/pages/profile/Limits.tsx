import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../../lib/api";
import { categoryName, money, month, percent } from "../../lib/format";
import { t as common } from "../../lib/i18n";
import { mutate, state } from "../../lib/store";
import type { Budgets, Category, State } from "../../lib/types";
import { Button, Field, Icon, MoneyInput, Sheet, toast, toastFail } from "../../ui";
import { t } from "./copy";
import { byUse, LIMIT_ORDER } from "./budgets";

const FIRST = 6;

/** Only the changed limit is sent, so that other devices' limits are left alone. Null removes it. */
function setLimit(category: Category, amount: number | null) {
  return mutate(async () => {
    const budgets = await api.put<Budgets>("/api/budgets", { [category]: amount });
    // Shown at once, also when the refresh after it fails.
    if (state.value) state.value = { ...state.value, budgets };
  });
}

export function Limits({ data }: { data: State }) {
  const [editing, setEditing] = useState<Category | null>(null);
  const [all, setAll] = useState(false);
  const tiles = useRef<HTMLUListElement>(null);
  // "Show more" is gone once pressed, so the keyboard continues at the first new tile.
  useEffect(() => {
    if (all) tiles.current?.children[FIRST]?.querySelector("button")?.focus();
  }, [all]);
  const { budgets, overview, me } = data;
  const spent = overview.months.find((m) => m.month === overview.current_month)?.by_category ?? {};

  const used = byUse(budgets, spent);
  const free = LIMIT_ORDER.filter((category) => !budgets[category]);
  const total = used.reduce((sum, category) => sum + budgets[category]!, 0);

  return (
    <section class="profile-limits" aria-labelledby="profile-limits">
      <header>
        <h2 id="profile-limits" tabIndex={-1}>{t("limits")}</h2>
        {used.length === 0 && <p class="profile-muted">{t("limitsText")}</p>}
      </header>

      {used.length > 0 && (
        <>
          <div class="profile-sum">
            <p class="profile-total num" style={{ "--chars": money(total).length }}>{money(total)}</p>
            <p class="profile-muted">
              {t("limitsTotal")}
              {me.income ? `. ${t("limitsShare", { share: percent(Math.round((total / me.income) * 100) * 100) })}.` : ""}
            </p>
          </div>
          <ul class="profile-rows">
            {used.map((category) => (
              <li key={category}>
                <LimitRow category={category} spent={spent[category] ?? 0} limit={budgets[category]!}
                  onClick={() => setEditing(category)} />
              </li>
            ))}
          </ul>
        </>
      )}

      {free.length > 0 && (
        <div class="profile-add">
          {used.length > 0 && <h3>{t("addLimit")}</h3>}
          <ul class="profile-tiles" ref={tiles}>
            {(all ? free : free.slice(0, FIRST)).map((category) => (
              <li key={category}>
                <button type="button" class="profile-tile" onClick={() => setEditing(category)}>
                  <Icon name={category} size={26} />
                  <span>{categoryName(category)}</span>
                </button>
              </li>
            ))}
          </ul>
          {!all && free.length > FIRST && (
            <button type="button" class="profile-link" onClick={() => setAll(true)}>{t("showMore")}</button>
          )}
        </div>
      )}

      <Sheet open={editing !== null} onClose={() => setEditing(null)}
        title={editing ? t("limitFor", { category: categoryName(editing) }) : ""}>
        {editing && (
          <LimitForm key={editing} category={editing} current={budgets[editing] ?? null}
            hint={t("limitHint", { month: month(overview.current_month), amount: money(spent[editing] ?? 0) })}
            onDone={() => setEditing(null)} />
        )}
      </Sheet>
    </section>
  );
}

function LimitRow({ category, spent, limit, onClick }: { category: Category; spent: number; limit: number; onClick: () => void }) {
  const left = limit - spent;
  const filled = limit > 0 ? Math.min(1, Math.max(0, spent / limit)) : spent > 0 ? 1 : 0;
  return (
    <button type="button" class={left < 0 ? "profile-row profile-row-over" : "profile-row"} onClick={onClick}>
      <span class="profile-row-icon"><Icon name={category} size={24} /></span>
      <span class="profile-row-main">
        <span class="profile-row-line">
          <span class="profile-row-name">{categoryName(category)}</span>
          <span class="profile-row-left">
            {left < 0 ? t("over", { amount: money(-left) }) : t("left", { amount: money(left) })}
          </span>
        </span>
        <span class="profile-bar" aria-hidden="true"><span style={{ transform: `scaleX(${filled})` }} /></span>
        <span class="profile-muted">{t("spent", { spent: money(spent), limit: money(limit) })}</span>
      </span>
      <Icon name="chevron-right" size={20} />
    </button>
  );
}

interface LimitFormProps { category: Category; current: number | null; hint: string; onDone: () => void }

function LimitForm({ category, current, hint, onDone }: LimitFormProps) {
  const [amount, setAmount] = useState(current);
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [failed, setFailed] = useState(false);

  const run = async (kind: "save" | "remove") => {
    if (busy) return;
    setBusy(kind);
    setFailed(false);
    try {
      await setLimit(category, kind === "save" ? amount : null);
      if (kind === "save") toast(t("limitSaved"));
      else toast(t("limitRemoved"), { undo: () => void setLimit(category, current).catch(() => toastFail(t("failed"))) });
      onDone();
    } catch {
      setFailed(true);
    } finally {
      setBusy(null); // also when saved: the form is used again if the sheet is opened before it has slid away
    }
  };

  return (
    <form
      class="profile-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (amount) void run("save");
      }}
    >
      <Field label={t("limitLabel")} hint={hint} error={failed ? t("failed") : null}>
        <MoneyInput value={amount} onInput={setAmount} autofocus />
      </Field>
      <Button variant="cta" type="submit" full busy={busy === "save"} disabled={!amount}>{common("save")}</Button>
      {current !== null && (
        <Button full busy={busy === "remove"} onClick={() => void run("remove")}>{t("limitRemove")}</Button>
      )}
    </form>
  );
}
