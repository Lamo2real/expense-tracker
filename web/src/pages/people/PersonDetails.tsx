import { useEffect, useRef, useState } from "preact/hooks";
import type { Person } from "../../lib/types";
import { Button, SendButton } from "../../ui";
import { t } from "./copy";
import { cleanEmail, errorText, isEmail, type Status } from "./model";
import { PersonFields } from "./PersonFields";
import { StatusTag } from "./StatusTag";

interface PersonDetailsProps {
  person: Person;
  status: Status;
  onResend: () => Promise<void>;
  onSave: (change: { name: string; email?: string }) => Promise<void>;
  onSwitch: () => Promise<void>;
  onRemove: () => void;
}

/** The inside of the sheet for one person. */
export function PersonDetails({ person, status, onResend, onSave, onSwitch, onRemove }: PersonDetailsProps) {
  const [editing, setEditing] = useState(false);
  const [switching, setSwitching] = useState(false);

  // Back from the form, the keyboard continues at the button that opened it.
  const actions = useRef<HTMLDivElement>(null);
  const edited = useRef(false);
  useEffect(() => {
    if (!editing && edited.current) actions.current!.querySelector("button")!.focus();
    edited.current = editing;
  }, [editing]);

  if (editing) return <EditForm person={person} onSave={onSave} onDone={() => setEditing(false)} />;

  const switchAccess = async () => {
    setSwitching(true);
    await onSwitch();
    setSwitching(false);
  };

  return (
    <div class="people-details">
      <p class="people-address">{person.email}</p>
      <div class="people-state">
        <StatusTag status={status} />
        <p>{t(`${status}Text`)}</p>
      </div>
      {person.status === "invited" && <SendButton label={t("resend")} sentLabel={t("sent")} onSend={onResend} />}
      <div class="people-actions" ref={actions}>
        <Button icon="edit" full onClick={() => setEditing(true)}>{t("edit")}</Button>
        {person.status !== "invited" && (
          <Button icon={person.status === "active" ? "pause" : "play"} full busy={switching} onClick={switchAccess}>
            {t(person.status === "active" ? "pause" : "resume")}
          </Button>
        )}
        <Button icon="trash" variant="danger" full onClick={onRemove}>{t("remove")}</Button>
      </div>
    </div>
  );
}

function EditForm({ person, onSave, onDone }: Pick<PersonDetailsProps, "person" | "onSave"> & { onDone: () => void }) {
  const [name, setName] = useState(person.name);
  const [email, setEmail] = useState(person.email);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const invited = person.status === "invited"; // after that, the address belongs to the person
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => form.current!.querySelector("input")!.focus(), []);
  const ready = name.trim() !== "" && isEmail(email);

  const save = async (event: Event) => {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try {
      await onSave({ name: name.trim(), ...(invited && { email: cleanEmail(email) }) });
      onDone();
    } catch (cause) {
      setError(errorText(cause));
      setBusy(false);
    }
  };

  return (
    <form class="people-form" ref={form} onSubmit={save}>
      <PersonFields name={name} email={email} onName={setName} onEmail={invited ? setEmail : undefined} />
      {error && <p class="people-error" role="alert">{error}</p>}
      <div class="people-actions">
        <Button type="submit" variant="cta" full busy={busy} disabled={!ready}>{t("save")}</Button>
        <Button full onClick={onDone}>{t("cancel")}</Button>
      </div>
    </form>
  );
}
