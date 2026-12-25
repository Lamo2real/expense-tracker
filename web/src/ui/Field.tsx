import { createContext, type ComponentChildren, type InputHTMLAttributes, type Ref } from "preact";
import { useContext, useId, useState } from "preact/hooks";
import type { Category } from "../lib/types";
import { formatAmount, parseAmount } from "./amount";
import { Icon } from "./Icon";
import { ServiceLogo } from "./ServiceLogo";

/** Links a field's hint or error to the input inside it. */
const FieldNote = createContext<{ "aria-describedby"?: string; "aria-invalid"?: boolean }>({});

interface FieldProps {
  label: string;
  hint?: string;
  error?: string | null;
  children: ComponentChildren;
}

export function Field({ label, hint, error, children }: FieldProps) {
  const id = useId();
  const note = error || hint;
  return (
    <div class="field">
      <label>
        <span class="field-label">{label}</span>
        <FieldNote.Provider value={{ "aria-describedby": note ? id : undefined, "aria-invalid": error ? true : undefined }}>
          {children}
        </FieldNote.Provider>
      </label>
      <p id={id} class={error ? "field-error" : "field-hint"} aria-live="polite">{note}</p>
    </div>
  );
}

type TextInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onInput" | "type" | "role"> & {
  type?: "text" | "email" | "search" | "date" | "month";
  value: string;
  onInput: (value: string) => void;
  ref?: Ref<HTMLInputElement>;
};

export function TextInput({ type = "text", onInput, autocorrect, ...native }: TextInputProps) {
  const note = useContext(FieldNote);
  // Preact sets "autocorrect" as a property, where Safari reads the word "off" as true. With a capital it becomes an attribute.
  // It also types each input type apart, which a plain union cannot satisfy.
  const attributes = { ...note, ...native, autoCorrect: autocorrect, type } as InputHTMLAttributes<HTMLInputElement>;
  return <input class="input" {...attributes} onInput={(e) => onInput(e.currentTarget.value)} />;
}

interface MoneyInputProps {
  value: number | null;
  onInput: (ore: number | null) => void;
  autofocus?: boolean;
  id?: string;
}

export function MoneyInput({ value, onInput, autofocus, id }: MoneyInputProps) {
  const note = useContext(FieldNote);
  const [text, setText] = useState("");
  // Keep what the person typed for as long as it means the same amount.
  const shown = parseAmount(text) === value ? text : formatAmount(value);

  const input = (el: HTMLInputElement) => {
    const next = el.value;
    const ore = parseAmount(next);
    if (ore === null && !/^\s*[.,]?$/.test(next)) {
      el.value = shown; // not an amount: ignore the key
      return;
    }
    setText(next);
    onInput(ore);
  };

  return (
    <span class="money">
      <input id={id} class="input money-input num" type="text" inputMode="decimal" autocomplete="off" placeholder="0"
        autofocus={autofocus} {...note} value={shown}
        onInput={(e) => input(e.currentTarget)} onBlur={() => setText(formatAmount(value))} />
      <span class="money-unit" aria-hidden="true">kr</span>
    </span>
  );
}

interface ChoiceProps<T> {
  /** `service` shows that company's logo instead of the icon. */
  options: { value: T; label: string; icon?: Category; service?: string }[];
  value: T | null;
  onChange: (value: T) => void;
  label: string;
  error?: string | null;
}

export function Choice<T>({ options, value, onChange, label, error }: ChoiceProps<T>) {
  const name = useId();
  return (
    <fieldset class={error ? "choice choice-missing" : "choice"} aria-describedby={error ? `${name}-error` : undefined}>
      <legend class="field-label">{label}</legend>
      {error && <p id={`${name}-error`} class="field-error">{error}</p>}
      <div class={options.some((o) => o.icon) ? "choice-tiles" : "choice-pills"}>
        {options.map((o) => (
          <label key={o.label} class="choice-option">
            <input type="radio" class="sr-only" name={name} checked={o.value === value} onChange={() => onChange(o.value)} />
            {o.icon && (o.service
              ? <ServiceLogo service={o.service} name={o.label} category={o.icon} size={26} /> : <Icon name={o.icon} size={26} />)}
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
