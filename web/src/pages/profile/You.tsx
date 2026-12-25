import { useState } from "preact/hooks";
import { api } from "../../lib/api";
import { lang, setLang } from "../../lib/i18n";
import { setSounds, soundsOn } from "../../lib/sound";
import { mutate, state } from "../../lib/store";
import type { Lang, Me } from "../../lib/types";
import { Choice, Field, MoneyInput, TextInput, toastFail } from "../../ui";
import { t } from "./copy";

function saveMe(change: Partial<Pick<Me, "name" | "lang" | "income">>) {
  return mutate(async () => {
    const me = await api.put<Me>("/api/me", change);
    // Shown at once, also when the refresh after it fails.
    if (state.value) state.value = { ...state.value, me };
  });
}

/** Keeps what is typed until it is saved. `commit` runs when the person leaves the field or presses Enter. */
function useAutosave<T>(current: T, save: (value: T) => Promise<unknown>) {
  const [draft, setDraft] = useState<{ value: T } | null>(null);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const value = draft ? draft.value : current;

  const edit = (next: T) => {
    setDraft({ value: next });
    setStatus("idle");
  };
  const commit = async () => {
    if (!draft || status === "saving") return;
    if (draft.value === current) return setDraft(null);
    setStatus("saving");
    try {
      await save(draft.value);
      // Typed again while saving: keep the newer text, it is saved next.
      setDraft((now) => (now === draft ? null : now));
      setStatus((now) => (now === "saving" ? "saved" : now));
    } catch {
      setStatus((now) => (now === "saving" ? "failed" : now));
    }
  };
  const note = status === "saving" ? t("saving") : status === "saved" ? t("saved") : undefined;
  return { value, edit, commit, note, error: status === "failed" ? t("failed") : null };
}

export function You({ me }: { me: Me }) {
  const name = useAutosave(me.name, (value) => saveMe({ name: value.trim() }));
  const income = useAutosave(me.income, (value) => saveMe({ income: value }));
  const nameMissing = !name.value.trim();

  const changeLang = async (next: Lang) => {
    const before = lang.value;
    setLang(next);
    try {
      await saveMe({ lang: next });
    } catch {
      setLang(before);
      toastFail(t("failed"));
    }
  };

  const commitName = () => {
    if (!nameMissing) void name.commit();
  };

  return (
    <section class="profile-you" aria-labelledby="profile-you">
      <h2 id="profile-you">{t("you")}</h2>
      <form
        onFocusOut={commitName}
        onSubmit={(event) => {
          event.preventDefault();
          commitName();
        }}
      >
        <Field label={t("name")} hint={name.note} error={nameMissing ? t("nameMissing") : name.error}>
          <TextInput value={name.value} onInput={name.edit} autocomplete="name" maxLength={80} enterkeyhint="done" />
        </Field>
      </form>
      <form
        onFocusOut={() => void income.commit()}
        onSubmit={(event) => {
          event.preventDefault();
          void income.commit();
        }}
      >
        <Field label={t("income")} hint={income.note ?? t("incomeHint")} error={income.error}>
          <MoneyInput id="profile-income" value={income.value} onInput={income.edit} />
        </Field>
      </form>
      <Choice<Lang>
        label={t("language")}
        options={[
          { value: "sv", label: "Svenska" },
          { value: "en", label: "English" },
        ]}
        value={lang.value}
        onChange={changeLang}
      />
      <label class="profile-switch">
        <span>{t("sounds")}</span>
        <input type="checkbox" role="switch" checked={soundsOn.value} onChange={(event) => setSounds(event.currentTarget.checked)} />
      </label>
    </section>
  );
}
