import { useState } from "preact/hooks";
import { api } from "../../lib/api";
import { Link } from "../../lib/router";
import { mutate, state } from "../../lib/store";
import type { Me } from "../../lib/types";
import { toastFail } from "../../ui";
import { Contact } from "../contact/Contact";
import { t } from "./copy";

export function Counting({ me }: { me: Me }) {
  return (
    <section class="profile-counting" aria-labelledby="profile-counting">
      <h2 id="profile-counting">{t("privacy")}</h2>
      {me.role !== "owner" && <CountMe me={me} />}
      <Link class="profile-link" href="/privacy">{t("privacyLink")}</Link>
      <Contact />
    </section>
  );
}

function CountMe({ me }: { me: Me }) {
  const [saving, setSaving] = useState<boolean | null>(null); // the new choice, shown until it is saved
  const counted = me.counted !== false; // a copy saved on this device before the release has no answer, which means yes

  const change = async (next: boolean) => {
    setSaving(next);
    try {
      await mutate(async () => {
        const saved = await api.put<Me>("/api/me", { counted: next });
        // Shown at once, also when the refresh after it fails.
        if (state.value) state.value = { ...state.value, me: saved };
      });
    } catch {
      toastFail(t("failed"));
    } finally {
      setSaving(null);
    }
  };

  return (
    <label class="profile-switch">
      <span>{t("countMe")}</span>
      <input type="checkbox" role="switch" checked={saving ?? counted}
        onClick={(event) => saving !== null && event.preventDefault()} // one change at a time, without losing focus
        onChange={(event) => void change(event.currentTarget.checked)} />
    </label>
  );
}
