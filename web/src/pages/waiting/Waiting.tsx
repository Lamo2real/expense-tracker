import { computed, signal } from "@preact/signals";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { api, ApiFail } from "../../lib/api";
import { dayString, today } from "../../lib/date";
import { categoryName, day, exactMoney } from "../../lib/format";
import { readPayment } from "../../lib/payment";
import { mutate, session, state } from "../../lib/store";
import type { Waiting as Item } from "../../lib/types";
import { Button, ServiceLogo, Skeleton, toast, toastFail } from "../../ui";
import { errorText } from "../add/copy";
import { toastAdded } from "../add/form";
import { addOpen } from "../add/open";
import { t } from "./copy";
import { alreadyThere } from "./logic";
import type { Match } from "./match";
import "./Waiting.css";

/** Taken away here, and on the server once it is too late for undo. */
const removed = signal<ReadonlySet<string>>(new Set());
const setRemoved = (id: string, yes: boolean) => {
  const next = new Set(removed.value);
  if (yes) next.add(id);
  else next.delete(id);
  removed.value = next;
};

/** Payments from the phone that wait for the person, newest first. */
export const waiting = computed(() => (state.value?.waiting ?? []).filter((item) => !removed.value.has(item.id)));

const fail = (error: unknown) => toastFail(errorText(error instanceof ApiFail ? error.code : "server_error"));

const DOUBLE_TAP_MS = 600;
let removedAt = 0;

function remove({ id }: Item) {
  if (Date.now() - removedAt < DOUBLE_TAP_MS) return; // the second tap would take the next card, and the undo of this one
  removedAt = Date.now();
  setRemoved(id, true);
  const forGood = () => mutate(() => api.del(`/api/waiting/${id}`)).catch((error) => {
    setRemoved(id, false);
    if (session.value === "in") fail(error); // not to someone who has signed out meanwhile
  });
  toast(t("removed"), { undo: () => setRemoved(id, false), gone: () => void forGood() });
}

function dayOf(date: string, inSentence = false): string {
  if (date === today.value) return t("today");
  if (date === dayString(-1)) return t("yesterday");
  return inSentence ? t("onDay", { day: day(date, "short") }) : day(date, "short");
}

/** One at a time, so that there is always one clear thing to press. */
export function Waiting() {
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
      <Card item={first} others={items.slice(1)} />
    </section>
  );
}

function Card({ item, others }: { item: Item; others: Item[] }) {
  const purchases = state.value!.purchases;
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

  if (found?.id !== item.id) return <Skeleton height="148px" />;
  const { name, service, category } = found.match;
  const { amount, foreign } = payment;

  if (payment.skip && bought !== item.id) {
    return (
      <>
        <Row name={name} match={found.match} amount={amount} detail={dayOf(item.date)} />
        <p>{t("notPayment")}</p>
        <div class="waiting-actions">
          <Button variant="cta" full onClick={() => remove(item)}>{t("remove")}</Button>
          <Button full onClick={() => setBought(item.id)}>{t("isPayment")}</Button>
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
    addOpen.value = {
      kind: "purchase",
      draft: { id: item.id, name, service, category, amount, date: item.date, note: amount === null ? inKronor : undefined },
    };
  };
  const add = async () => {
    setBusy(true);
    try {
      const saved = name || categoryName(category!);
      await mutate(async () => {
        await api.post("/api/purchases", { id: item.id, name: saved, service, category, amount, date: item.date });
        setRemoved(item.id, true); // also when the refresh after it fails
      });
      toastAdded({ path: "/api/purchases", id: item.id, name: saved });
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };
  const ready = amount !== null && category !== null;

  return (
    <>
      <Row name={name} match={found.match} amount={amount}
        detail={category ? `${categoryName(category)}, ${dayOf(item.date)}` : dayOf(item.date)} />
      {note && <p>{note}</p>}
      <div class="waiting-actions">
        <Button variant="cta" full busy={busy} onClick={ready ? add : open}>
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
