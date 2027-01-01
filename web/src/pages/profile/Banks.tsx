import type { ComponentType } from "preact";
import { useState } from "preact/hooks";
import { api } from "../../lib/api";
import { hasEnded } from "../../lib/bank";
import { day } from "../../lib/format";
import { inDesktopApp } from "../../lib/install";
import { mutate } from "../../lib/store";
import type { LinkedBank } from "../../lib/types";
import { Button, Sheet, Skeleton, toast, toastFail } from "../../ui";
import type { ChoicesProps } from "../bank/Choices";
import { t } from "../bank/copy";

const untilDay = (until: number) => day(new Date(until * 1000).toISOString().slice(0, 10), "long");

/** Missing for those who cannot connect a bank. */
export function Banks({ banks }: { banks: LinkedBank[] | undefined }) {
  const [list, setList] = useState<{ banks: string[]; Choices: ComponentType<ChoicesProps> } | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null); // the bank, or the id of the one that is being disconnected
  if (!banks) return null;

  const choose = async () => {
    setChoosing(true);
    try {
      const [{ banks: all }, { Choices }] = await Promise.all([api.get<{ banks: string[] }>("/api/banks"), import("../bank/Choices")]);
      setList({ banks: all, Choices });
    } catch {
      setChoosing(false);
      toastFail(t("failed"));
    }
  };
  const connect = async (bank: string) => {
    setBusy(bank);
    try {
      const { url } = await api.post<{ url: string }>("/api/banks/connect", { bank });
      location.assign(url);
      setTimeout(() => setBusy(null), 5000); // for whoever comes back with the Back button
    } catch {
      setBusy(null);
      toastFail(t("failed"));
    }
  };
  const disconnect = async ({ id, bank }: LinkedBank) => {
    setBusy(id);
    try {
      await mutate(() => api.del(`/api/banks/${id}`));
      toast(t("disconnected", { bank }));
    } catch {
      toastFail(t("failed"));
    }
    setBusy(null);
  };

  return (
    <section class="profile-banks" aria-labelledby="profile-banks">
      <h2 id="profile-banks" tabIndex={-1}>{t("title")}</h2>
      <p class="profile-muted">{t("text")}</p>
      {banks.length > 0 && (
        <ul class="profile-bank-list">
          {banks.map((linked) => {
            const ended = hasEnded(linked.until);
            return (
              <li key={linked.id}>
                <p>
                  <strong>{linked.bank}</strong>
                  <span class={ended ? "profile-bank-ended" : "profile-muted"}>{ended ? t("ended") : t("until", { day: untilDay(linked.until) })}</span>
                </p>
                {ended && !inDesktopApp && (
                  <Button variant="cta" busy={busy === linked.bank} disabled={busy !== null} onClick={() => connect(linked.bank)}>{t("renew")}</Button>
                )}
                <button type="button" class="profile-link" disabled={busy !== null} aria-label={t("disconnectBank", { bank: linked.bank })}
                  onClick={() => disconnect(linked)}>{t("disconnect")}</button>
              </li>
            );
          })}
        </ul>
      )}
      {/* The computer app cannot open the bank's page and come back, so there it is done in the browser. */}
      {!inDesktopApp && (
        <Button variant={banks.length ? "quiet" : "cta"} full onClick={choose}>{t(banks.length ? "another" : "connect")}</Button>
      )}
      <Sheet open={choosing} onClose={() => setChoosing(false)} title={t("which")}>
        {list ? <list.Choices banks={list.banks} busy={busy} onChoose={connect} /> : <Skeleton height="320px" />}
      </Sheet>
    </section>
  );
}
