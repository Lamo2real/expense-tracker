import { useState } from "preact/hooks";
import { Field, TextInput } from "../../ui";
import { t } from "./copy";
import { isEmail } from "./model";

interface PersonFieldsProps {
  name: string;
  email: string;
  onName: (name: string) => void;
  onEmail?: (email: string) => void; // without it, the address cannot be changed
}

export function PersonFields({ name, email, onName, onEmail }: PersonFieldsProps) {
  const [left, setLeft] = useState(false);
  const wrong = left && email.trim() !== "" && !isEmail(email);
  return (
    <>
      <Field label={t("name")}>
        <TextInput value={name} onInput={onName} maxLength={80} autocomplete="off" autocapitalize="words" />
      </Field>
      {onEmail && (
        <Field label={t("email")} error={wrong ? t("badEmail") : null}>
          <TextInput value={email} onInput={onEmail} onFocus={() => setLeft(false)} onBlur={() => setLeft(true)}
            inputMode="email" maxLength={254} autocomplete="off" autocapitalize="none" spellcheck={false} />
        </Field>
      )}
    </>
  );
}
