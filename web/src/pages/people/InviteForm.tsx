import { useState } from "preact/hooks";
import { lang } from "../../lib/i18n";
import type { Lang } from "../../lib/types";
import { Choice, SendButton } from "../../ui";
import { t } from "./copy";
import { cleanEmail, errorText, isEmail } from "./model";
import { PersonFields } from "./PersonFields";

export interface Invite { name: string; email: string; lang: Lang }

/** `onInvite` rejects when no mail was sent, so the plane only flies for a real one. */
export function InviteForm({ onInvite }: { onInvite: (invite: Invite) => Promise<void> }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [language, setLanguage] = useState<Lang>(lang.value);
  const [error, setError] = useState("");

  const send = async () => {
    setError("");
    try {
      await onInvite({ name: name.trim(), email: cleanEmail(email), lang: language });
    } catch (cause) {
      setError(errorText(cause));
      throw cause;
    }
    setName("");
    setEmail("");
  };

  return (
    <form class="people-form" onSubmit={(event) => event.preventDefault()} noValidate>
      <p class="people-muted">{t("addText")}</p>
      <PersonFields name={name} email={email} onName={setName} onEmail={setEmail} />
      <Choice label={t("language")} value={language} onChange={setLanguage}
        options={[{ value: "sv", label: "Svenska" }, { value: "en", label: "English" }]} />
      {error && <p class="people-error" role="alert">{error}</p>}
      <SendButton label={t("send")} sentLabel={t("sent")} onSend={send} ownError disabled={!name.trim() || !isEmail(email)} />
    </form>
  );
}
