import { useEffect, useRef, useState } from "preact/hooks";
import { api, ApiFail } from "../lib/api";
import { day } from "../lib/format";
import { lang } from "../lib/i18n";
import { me } from "../lib/store";
import type { Person } from "../lib/types";
import { Button, ConfirmSheet, Empty, Icon, Sheet, Skeleton, TextInput, toast, toastFail } from "../ui";
import "./People.css";
import { t } from "./people/copy";
import { InviteForm, type Invite } from "./people/InviteForm";
import { errorText, isFound, nameOf, statusOf } from "./people/model";
import { PersonDetails } from "./people/PersonDetails";
import { StatusTag } from "./people/StatusTag";

type View = { kind: "invite" } | { kind: "person" | "remove"; id: string };

const SEARCH_FROM = 11; // fewer people than this are seen at a glance
const SENT_PAUSE_MS = 1600; // time to see the plane fly before the sheet closes
const wide = matchMedia("(min-width: 900px)");

function useWide() {
  const [matches, setMatches] = useState(wide.matches);
  useEffect(() => {
    const update = () => setMatches(wide.matches);
    wide.addEventListener("change", update);
    return () => wide.removeEventListener("change", update);
  }, []);
  return matches;
}

const personPath = (id: string) => `/api/people/${encodeURIComponent(id)}`;

const byName = (a: Person, b: Person) => nameOf(a).localeCompare(nameOf(b), lang.value);

async function fetchPeople(): Promise<Person[]> {
  const { people } = await api.get<{ people: Person[] }>("/api/people");
  return people.filter((person) => person.role !== "owner").sort(byName);
}

/** The shell sends everyone else home; the server refuses them too. */
export default function People() {
  return me.value?.role === "owner" ? <PeoplePage /> : null;
}

function PeoplePage() {
  const isWide = useWide();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [mailFailed, setMailFailed] = useState<Record<string, boolean>>({});
  const [formKey, setFormKey] = useState(0); // a new key empties the invite form
  const [view, setView] = useState<View | null>(null);
  const [query, setQuery] = useState("");
  const searchField = useRef<HTMLInputElement>(null);

  const load = async () => {
    setFailed(false);
    try {
      setPeople(await fetchPeople());
    } catch {
      setFailed(true);
    }
  };
  useEffect(() => void load(), []);

  /** The server's answer to a change. The list itself can lag a moment behind, so it is not fetched again. */
  const put = (person: Person) =>
    setPeople((all) => all && [...all.filter((other) => other.id !== person.id), person].sort(byName));

  /** After a change that failed half-way. When this fails too, the list stays as it was. */
  const reload = async (): Promise<Person[]> => {
    try {
      const next = await fetchPeople();
      setPeople(next);
      return next;
    } catch {
      return people ?? [];
    }
  };

  const markMail = (id: string, failed: boolean) => setMailFailed((all) => ({ ...all, [id]: failed }));
  // A sheet that is on its way out must not close the one that replaced it.
  const close = (kind: View["kind"]) => setView((now) => (now?.kind === kind ? null : now));

  const invite = async (input: Invite) => {
    const known = new Set(people?.map((person) => person.id));
    try {
      put(await api.post<Person>("/api/people", input));
      setQuery(""); // so that the new person shows
    } catch (error) {
      // The person can be saved even though the mail failed. Then the next step is to send again, not to add again.
      const added = (await reload()).find((person) => person.email.toLowerCase() === input.email && !known.has(person.id));
      if (added) {
        markMail(added.id, true);
        setView({ kind: "person", id: added.id });
        setQuery("");
        setFormKey((key) => key + 1);
      }
      throw error;
    }
    setTimeout(() => close("invite"), SENT_PAUSE_MS);
  };

  const resend = async (person: Person) => {
    try {
      put(await api.post<Person>(`${personPath(person.id)}/invite`));
    } catch (error) {
      // 409: they joined a moment ago, so no invite is needed.
      if (!(error instanceof ApiFail && error.status === 409)) markMail(person.id, true);
      await reload();
      throw error;
    }
    markMail(person.id, false);
  };

  const save = async (person: Person, change: { name: string; email?: string }) => {
    put(await api.put<Person>(personPath(person.id), change));
    if (change.email && change.email !== person.email) markMail(person.id, false);
    toast(t("savedToast"));
  };

  const setStatus = async (person: Person, status: "active" | "disabled") => {
    try {
      put(await api.put<Person>(personPath(person.id), { status }));
    } catch (error) {
      toastFail(errorText(error));
      return;
    }
    close("person"); // nothing outside an open sheet can be pressed, and that includes the toast's undo
    const name = nameOf(person);
    if (status === "active") toast(t("resumedToast", { name }));
    else toast(t("pausedToast", { name }), { undo: () => void setStatus(person, "active") });
  };

  const remove = async (person: Person) => {
    try {
      await api.del(personPath(person.id));
    } catch (error) {
      toastFail(errorText(error));
      return;
    }
    setPeople((all) => all?.filter((other) => other.id !== person.id) ?? null);
    close("remove");
    toast(t("removedToast", { name: nameOf(person) }));
  };

  const selected = view && "id" in view ? people?.find((person) => person.id === view.id) : undefined;
  const count = people?.length ?? 0;
  const search = count >= SEARCH_FROM ? query.trim() : "";
  const shown = people?.filter((person) => isFound(person, search)) ?? [];
  const clearSearch = () => {
    setQuery("");
    searchField.current?.focus();
  };
  const inviteButton = <Button variant="cta" icon="plus" full onClick={() => setView({ kind: "invite" })}>{t("add")}</Button>;

  let list;
  if (people && count === 0) {
    list = <Empty icon="people" title={t("emptyTitle")} text={t("emptyText")} action={isWide ? undefined : inviteButton} />;
  } else if (people && shown.length === 0) {
    list = (
      <Empty icon="search" title={t("noMatchTitle")} text={t("noMatchText", { query: search })}
        action={<Button onClick={clearSearch}>{t("showAll")}</Button>} />
    );
  } else if (people) {
    list = (
      <ul class="people-list">
        {shown.map((person) => (
          <li key={person.id}>
            <button type="button" class="people-row" onClick={() => setView({ kind: "person", id: person.id })}>
              <span class="people-initial" aria-hidden="true">{[...nameOf(person)][0]?.toUpperCase()}</span>
              <span class="people-who">
                <span class="people-name">{nameOf(person)}</span>
                {person.name && <span class="people-email">{person.email}</span>}
              </span>
              <StatusTag status={statusOf(person, mailFailed[person.id])} />
              <span class="people-date">{t("added", { date: day(person.created, "medium") })}</span>
              <Icon name="chevron-right" size={20} />
            </button>
          </li>
        ))}
      </ul>
    );
  } else if (failed) {
    list = <Empty icon="people" title={t("errorTitle")} text={t("errorText")} action={<Button onClick={load}>{t("retry")}</Button>} />;
  } else {
    list = (
      <div class="people-loading" aria-busy="true">
        {[0, 1, 2].map((row) => <Skeleton key={row} height="72px" />)}
      </div>
    );
  }

  return (
    <div class="people">
      <header class="people-head">
        <h1>{count === 0 ? t("title") : count === 1 ? t("one") : t("many", { count })}</h1>
        <p class="people-privacy">
          <Icon name="lock" size={22} />
          <span>{t("privacy")}</span>
        </p>
      </header>

      {isWide ? (
        <section class="people-invite" aria-labelledby="people-invite-title">
          <h2 id="people-invite-title">{t("add")}</h2>
          <InviteForm key={formKey} onInvite={invite} />
        </section>
      ) : (
        count > 0 && inviteButton
      )}

      <section class="people-main" aria-label={t("title")}>
        {count >= SEARCH_FROM && (
          <TextInput ref={searchField} type="search" value={query} onInput={setQuery} placeholder={t("search")} aria-label={t("search")}
            autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck={false} enterkeyhint="search" />
        )}
        <p class="sr-only" role="status">
          {search && (shown.length === 0 ? t("noMatchTitle") : shown.length === 1 ? t("one") : t("many", { count: shown.length }))}
        </p>
        {list}
      </section>

      {/* Keys keep what is typed when a tablet is turned and the layout above changes. */}
      <Sheet key="invite" open={!isWide && view?.kind === "invite"} onClose={() => close("invite")} title={t("add")}>
        <InviteForm key={formKey} onInvite={invite} />
      </Sheet>

      <Sheet key="person" open={view?.kind === "person" && !!selected} onClose={() => close("person")} title={selected ? nameOf(selected) : ""}>
        {selected && (
          <PersonDetails key={selected.id} person={selected} status={statusOf(selected, mailFailed[selected.id])}
            onResend={() => resend(selected)}
            onSave={(change) => save(selected, change)}
            onSwitch={() => setStatus(selected, selected.status === "active" ? "disabled" : "active")}
            onRemove={() => setView({ kind: "remove", id: selected.id })} />
        )}
      </Sheet>

      <ConfirmSheet key="remove" open={view?.kind === "remove" && !!selected} onClose={() => close("remove")}
        onConfirm={() => selected && remove(selected)}
        title={t("removeTitle", { name: selected ? nameOf(selected) : "" })} text={t("removeText")} confirmLabel={t("remove")} />
    </div>
  );
}
