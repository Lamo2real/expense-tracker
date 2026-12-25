import { useState } from "preact/hooks";
import { api, ApiFail } from "../../lib/api";
import { inDesktopApp } from "../../lib/install";
import { createPasskey } from "../../lib/passkey";
import { logout, mutate } from "../../lib/store";
import type { Me } from "../../lib/types";
import { Button, ConfirmSheet, Field, Icon, Sheet, TextInput, toast, toastFail } from "../../ui";
import { canUsePasskey, passkeyIcon, passkeyName } from "../auth/device";
import { t } from "./copy";

export function Access({ me }: { me: Me }) {
  const supported = canUsePasskey.value;
  const [busy, setBusy] = useState<"key" | "out" | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const addKey = async () => {
    setBusy("key");
    try {
      await mutate(createPasskey);
      toast(t("keyAdded"));
    } catch (error) {
      const code = error instanceof ApiFail ? error.code : "";
      if (code !== "cancelled") toastFail(t(code === "passkey_exists" ? "keyExists" : "failed"));
    } finally {
      setBusy(null);
    }
  };

  const signOut = async () => {
    setBusy("out");
    try {
      await logout();
    } catch {
      toastFail(t("failed"));
      setBusy(null);
    }
  };

  const signOutEverywhere = () => logout(true).catch(() => toastFail(t("failed")));

  return (
    <section class="profile-access" aria-labelledby="profile-access">
      <h2 id="profile-access">{t("signIn")}</h2>
      {me.has_passkey ? (
        <p class="profile-on"><Icon name="check" size={22} />{t("keyOn")}</p>
      ) : (
        supported && <p class="profile-muted">{t("keyText")}</p>
      )}
      {supported && (
        <Button full icon={passkeyIcon()} busy={busy === "key"} onClick={addKey}>
          {me.has_passkey ? t("keyAddHere") : t("keyAdd", { method: passkeyName() })}
        </Button>
      )}
      <Button full icon="logout" busy={busy === "out"} onClick={signOut}>{t("signOut")}</Button>
      <button type="button" class="profile-link" onClick={() => setLeaving(true)}>{t("signOutAll")}</button>
      <ConfirmSheet open={leaving} onClose={() => setLeaving(false)} onConfirm={signOutEverywhere}
        title={t("signOutAllTitle")} text={t("signOutAllText")} confirmLabel={t("signOutAll")} />
      {me.role !== "owner" && (
        <>
          <button type="button" class="profile-link profile-delete" onClick={() => setDeleting(true)}>
            {t("deleteAccount")}
          </button>
          <Sheet open={deleting} onClose={() => setDeleting(false)} title={t("deleteTitle")}>
            <DeleteForm />
          </Sheet>
        </>
      )}
    </section>
  );
}

function DeleteForm() {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const word = t("deleteWord");
  const confirmed = typed.trim().toUpperCase() === word;

  const remove = async () => {
    if (busy || !confirmed) return;
    setBusy(true);
    setFailed(false);
    try {
      await api.del("/api/me");
    } catch {
      setFailed(true);
      setBusy(false);
      return;
    }
    // The account is gone. If clearing this device fails, a fresh start sees the ended session and clears it.
    await logout().catch(() => location.reload());
  };

  return (
    <form
      class="profile-form"
      onSubmit={(event) => {
        event.preventDefault();
        void remove();
      }}
    >
      <p>{t("deleteText")}</p>
      {!inDesktopApp && <p>{t("deleteSave")}</p>}
      <Field label={t("deleteLabel", { word })} error={failed ? t("failed") : null}>
        <TextInput value={typed} onInput={setTyped} autocomplete="off" autocapitalize="characters" spellcheck={false} />
      </Field>
      <Button variant="danger" type="submit" full busy={busy} disabled={!confirmed}>{t("deleteConfirm")}</Button>
    </form>
  );
}
