import { useState } from "preact/hooks";
import { api } from "../../lib/api";
import { mutate, state } from "../../lib/store";
import type { Me } from "../../lib/types";
import { toastFail } from "../../ui";
import { t } from "./copy";

export function Summary({ me }: { me: Me }) {
  const [saving, setSaving] = useState<boolean | null>(null); // the new choice, shown until it is saved
  const on = me.summary !== false; // a copy saved on this device before the release has no answer, which means yes

  const change = async (next: boolean) => {
    setSaving(next);
    try {
      await mutate(async () => {
        const saved = await api.put<Me>("/api/me", { summary: next });
        if (state.value) state.value = { ...state.value, me: saved };
      });
    } catch {
      toastFail(t("failed"));
    } finally {
      setSaving(null);
    }
  };

  return (
    <section class="profile-summary" aria-labelledby="profile-summary">
      <h2 id="profile-summary">{t("summaryTitle")}</h2>
      <label class="profile-switch">
        <span>{t("summaryMe")}</span>
        <input type="checkbox" role="switch" checked={saving ?? on}
          onClick={(event) => saving !== null && event.preventDefault()} // one change at a time, without losing focus
          onChange={(event) => void change(event.currentTarget.checked)} />
      </label>
      <p class="profile-muted">{t("summaryText")}</p>
    </section>
  );
}
