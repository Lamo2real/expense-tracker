import { computed } from "@preact/signals";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { api, ApiFail } from "../../lib/api";
import { dayString, today } from "../../lib/date";
import { categoryName, day, exactMoney } from "../../lib/format";
import { readPayment } from "../../lib/payment";
import { mutate, session, state } from "../../lib/store";
import type { Purchase, Waiting as Item } from "../../lib/types";
import { Button, ServiceLogo, Skeleton, toast, toastFail } from "../../ui";
import { errorText } from "../add/copy";
import { toastAdded } from "../add/form";
import { addOpen } from "../add/open";
import { t } from "./copy";
import { alreadyCounted, alreadyThere, cardChanged, isDoubleTap } from "./logic";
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

  return (
    <section class="waiting" aria-labelledby="waiting-title" ref={card}>
      <h2 id="waiting-title" ref={heading} tabIndex={-1}>{items.length > 1 ? t("titleMany", { count: items.length }) : t("title")}</h2>
      {purchases ? <Card item={first} others={items.slice(1)} purchases={purchases} /> : <CardSkeleton />}
    </section>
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
    const unknown: Match = { name: payment.name, service: null, category: null };
    // The companies are many, so they are only fetched when something waits.
    import("./match").then(({ matchPayment }) => matchPayment(payment, purchases)).catch(() => unknown)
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
