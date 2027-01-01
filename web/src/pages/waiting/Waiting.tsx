import { computed } from "@preact/signals";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { api, ApiFail } from "../../lib/api";
import { dayString, today } from "../../lib/date";
import { categoryName, day, exactMoney } from "../../lib/format";
import { readPayment } from "../../lib/payment";
import { mutate, session, state } from "../../lib/store";
import type { Category, Purchase, Waiting as Item } from "../../lib/types";
import { Button, Icon, ServiceLogo, Skeleton, toast, toastFail } from "../../ui";
import { errorText } from "../add/copy";
import { toastAdded } from "../add/form";
import { addOpen } from "../add/open";
import { type Ready, sortAll } from "./all";
import { t } from "./copy";
import { alreadyCounted, alreadyThere, cardChanged, isDoubleTap, otherSum } from "./logic";
import type { Match } from "./match";
import { putBack, removed, setRemoved } from "./removed";
import "./Waiting.css";

/** Payments from the phone that wait for the person, newest first. */
export const waiting = computed(() => (state.value?.waiting ?? []).filter((item) => !removed.value.has(item.id)));

const fail = (error: unknown, undo?: () => void) => toastFail(errorText(error instanceof ApiFail ? error.code : "server_error"), { undo });

export function remove(item: Item) {
  if (isDoubleTap()) return;
  cardChanged();
  setRemoved(item.id, true);
  const failed = (error: unknown, again?: () => void) => {
    if (session.value === "in") fail(error, again); // not to someone who has signed out meanwhile
  };
  const gone = api.del(`/api/waiting/${item.id}`);
  mutate(() => gone).catch((error) => {
    setRemoved(item.id, false);
    failed(error);
  });
  const undo = async () => {
    if (await gone.then(() => false, () => true)) return; // never removed, so the card is back already
    await mutate(async () => {
      await putBack(item);
      setRemoved(item.id, false);
    }).catch((error) => failed(error, undo));
  };
  toast(t("removed"), { undo });
}

export async function add(item: Item, purchase: Match & { amount: number | null }) {
  if (isDoubleTap()) return;
  try {
    await mutate(async () => {
      await api.post("/api/purchases", { id: item.id, ...purchase, date: item.date });
      setRemoved(item.id, true); // also when the refresh after it fails
      cardChanged();
    });
    toastAdded({ path: "/api/purchases", id: item.id, name: purchase.name, waiting: item });
  } catch (error) {
    fail(error);
  } finally {
    cardChanged(); // again: the next card came before the refresh, but some of its buttons work from now
  }
}

function dayOf(date: string, inSentence = false): string {
  if (date === today.value) return t("today");
  if (date === dayString(-1)) return t("yesterday");
  return inSentence ? t("onDay", { day: day(date, "short") }) : day(date, "short");
}

/** One at a time, so that there is always one clear thing to press. `purchases` also has last year's, and is null until they are here. */
export function Waiting({ purchases }: { purchases: Purchase[] | null }) {
  const items = waiting.value;
  const card = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const first = items[0]!;
  const shown = useRef(first.id);
  // The next card has new buttons. The keyboard and screen readers go on from its title.
  useLayoutEffect(() => {
    if (shown.current !== first.id && document.activeElement === document.body) heading.current!.focus({ preventScroll: true });
    shown.current = first.id;
  }, [first.id]);
  // The last card takes the button that had the focus with it.
  useLayoutEffect(() => {
    const el = card.current!;
    return () => {
      if (el.contains(document.activeElement)) document.querySelector("main")?.focus({ preventScroll: true });
    };
  }, []);

  const [busy, setBusy] = useState(false);
  const [oneByOne, setOneByOne] = useState(false);
  const { sorted, sorting } = useSorted(items, purchases, busy);
  const all = oneByOne ? null : sorted;
  const onAdd = async () => {
    setBusy(true);
    await addAll(sorted!.ready, sorted!.counted);
    setBusy(false);
  };
  const onOne = () => {
    cardChanged();
    setOneByOne(true);
    heading.current!.focus({ preventScroll: true }); // the button goes away
  };

  return (
    <section class="waiting" aria-labelledby="waiting-title" ref={card}>
      <h2 id="waiting-title" ref={heading} tabIndex={-1}>
        {all ? t("titleAll", { count: all.ready.length }) : items.length > 1 ? t("titleMany", { count: items.length }) : t("title")}
      </h2>
      {all ? <AddAll sorted={all} busy={busy} onAdd={onAdd} onOne={onOne} />
        : sorting && !oneByOne ? <CardSkeleton />
        : purchases ? <Card item={first} others={items.slice(1)} purchases={purchases} /> : <CardSkeleton />}
    </section>
  );
}

const AT_ONCE = 6;

/** Adds everything that is clear, and takes away what the totals have already. */
export async function addAll(ready: Ready[], counted: Item[]) {
  if (isDoubleTap()) return;
  cardChanged();
  const jobs = [
    ...ready.map(({ item, purchase }) => ({ item, run: () => api.post("/api/purchases", { id: item.id, ...purchase, date: item.date }) })),
    ...counted.map((item) => ({ item, run: () => api.del(`/api/waiting/${item.id}`) })),
  ];
  let added = 0;
  let wrong: unknown = null; // one that is refused does not stop the others
  const one = async ({ item, run }: (typeof jobs)[number]) => {
    try {
      await run();
      setRemoved(item.id, true);
      if (!counted.includes(item)) added++;
    } catch (error) {
      wrong ??= error;
    }
  };
  await mutate(async () => {
    for (let i = 0; i < jobs.length; i += AT_ONCE) await Promise.all(jobs.slice(i, i + AT_ONCE).map(one));
  });
  cardChanged();
  if (wrong) fail(wrong);
  else toast(t("addedAll", { count: added }));
}

type Sorted = Awaited<ReturnType<typeof sortAll>>;

/** What can be added with one tap. Null while it is being sorted, and when there is only one or none. */
function useSorted(items: Item[], purchases: Purchase[] | null, busy: boolean): { sorted: Sorted | null; sorting: boolean } {
  const many = items.filter((item) => item.from === "account").length > 1;
  const [found, setFound] = useState<Sorted | "failed" | null>(null);
  const recurring = state.value?.recurring;
  useEffect(() => {
    if (busy || !many || !purchases) return;
    let current = true;
    const show = (next: Sorted | "failed") => { if (current) setFound(next); };
    sortAll(items, purchases, recurring ?? []).then(show, () => show("failed"));
    return () => { current = false; };
  }, [items, purchases, recurring, busy, many]);
  const sorted = found && found !== "failed" && found.ready.length > 1 && (many || busy) ? found : null;
  return { sorted, sorting: many && !found };
}

/** For a bank that brings a month at once: one tap instead of fifty. */
function AddAll({ sorted: { ready, counted }, busy, onAdd, onOne }: { sorted: Sorted; busy: boolean; onAdd: () => void; onOne: () => void }) {
  const sums = new Map<Category, number>();
  for (const { purchase } of ready) sums.set(purchase.category, (sums.get(purchase.category) ?? 0) + purchase.amount);
  return (
    <>
      <ul class="waiting-all">
        {[...sums].sort((a, b) => b[1] - a[1]).map(([category, sum]) => (
          <li key={category}><Icon name={category} size={22} /><span>{categoryName(category)}</span><strong>{exactMoney(sum)}</strong></li>
        ))}
      </ul>
      {counted.length > 0 && <p>{t(counted.length === 1 ? "countedOne" : "countedMany", { count: counted.length })}</p>}
      <Button variant="cta" full busy={busy} onClick={onAdd}>{t("addAll", { count: ready.length })}</Button>
      <button type="button" class="waiting-change" disabled={busy} onClick={onOne}>{t("oneByOne")}</button>
    </>
  );
}

const CardSkeleton = () => <Skeleton height="148px" />;

function Card({ item, others, purchases }: { item: Item; others: Item[]; purchases: Purchase[] }) {
  const payment = useMemo(() => readPayment(item), [item.id]);
  const [found, setFound] = useState<{ id: string; match: Match } | null>(null);
  const [bought, setBought] = useState<string | null>(null); // the id of one that did not look like a payment, but is
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    const unknown: Match = { name: payment.name, service: null, category: item.category ?? null };
    // The companies are many, so they are only fetched when something waits.
    import("./match").then(({ matchItem }) => matchItem(item, purchases)).catch(() => unknown)
      .then((match) => { if (current) setFound({ id: item.id, match }); });
    return () => { current = false; };
  }, [payment, purchases]);

  if (found?.id !== item.id) return <CardSkeleton />;
  const { name, service, category } = found.match;
  const { amount, foreign } = payment;

  if (payment.skip && bought !== item.id) {
    const itIsAPayment = () => {
      if (isDoubleTap()) return;
      cardChanged();
      setBought(item.id);
    };
    return (
      <>
        <Row name={name} match={found.match} amount={amount} detail={dayOf(item.date)} />
        <p>{t("notPayment")}</p>
        <div class="waiting-actions">
          <Button variant="cta" full onClick={() => remove(item)}>{t("remove")}</Button>
          <Button full onClick={itIsAPayment}>{t("isPayment")}</Button>
        </div>
      </>
    );
  }

  const inKronor = foreign ? t("foreign", { amount: foreign }) : t("inKronor");
  const note = amount === null ? inKronor
    : !category ? t("what")
    : otherSum(found.match, item.date, state.value?.recurring ?? []) ? t("otherSum", { name })
    : alreadyThere(item, amount, purchases, others) ? t("have", { amount: exactMoney(amount), when: dayOf(item.date, true) })
    : null;

  const open = () => {
    if (isDoubleTap()) return;
    addOpen.value = {
      kind: "purchase",
      draft: { waiting: item, name, service, category, amount, date: item.date, note: amount === null ? inKronor : undefined },
    };
  };
  if (amount !== null && alreadyCounted(found.match, amount, item.date, state.value?.recurring ?? [])) {
    return (
      <>
        <Row name={name} match={found.match} amount={amount} detail={dayOf(item.date)} />
        <p>{t("counted", { name })}</p>
        <div class="waiting-actions">
          <Button variant="cta" full onClick={() => remove(item)}>{t("remove")}</Button>
          <Button full onClick={open}>{t("anyway")}</Button>
        </div>
      </>
    );
  }
  const addNow = async () => {
    setBusy(true);
    await add(item, { name: name || categoryName(category!), service, category, amount });
    setBusy(false);
  };
  const ready = amount !== null && category !== null;

  return (
    <>
      <Row name={name} match={found.match} amount={amount}
        detail={category ? `${categoryName(category)}, ${dayOf(item.date)}` : dayOf(item.date)} />
      {note && <p>{note}</p>}
      <div class="waiting-actions">
        <Button variant="cta" full busy={busy} onClick={ready ? addNow : open}>
          {t(ready ? "add" : amount === null ? "fillIn" : "choose")}
        </Button>
        <Button full disabled={busy} onClick={() => remove(item)}>{t("notMine")}</Button>
      </div>
      {ready && <button type="button" class="waiting-change" disabled={busy} onClick={open}>{t("change")}</button>}
    </>
  );
}

function Row({ name, match, amount, detail }: { name: string; match: Match; amount: number | null; detail: string }) {
  return (
    <div class="waiting-row">
      <ServiceLogo service={match.service} name={name} category={match.category ?? "other"} size={52} />
      <p>
        <strong>{name || t("noName")}</strong>
        <span>{detail}</span>
      </p>
      {amount !== null && <strong class="waiting-amount">{exactMoney(amount)}</strong>}
    </div>
  );
}
