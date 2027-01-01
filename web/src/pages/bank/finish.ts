import { api, ApiFail } from "../../lib/api";
import { forgetAnswer, readAnswer, syncBanks } from "../../lib/bank";
import { refresh } from "../../lib/store";
import { toast, toastFail } from "../../ui";
import { t } from "./copy";

/** Someone has come back from their bank and is signed in. */
export async function finishBank(): Promise<void> {
  const answer = readAnswer();
  if (!answer) return;
  if (!answer.code) {
    forgetAnswer();
    return toastFail(t("cancelled"));
  }
  let bank: string;
  try {
    ({ bank } = await api.post<{ bank: string }>("/api/banks/finish", { code: answer.code, state: answer.state }));
  } catch (error) {
    // Signed out after all, or no internet: the answer waits for the next sign-in or start.
    if (error instanceof ApiFail && error.status === 401) return;
    const code = error instanceof ApiFail ? error.code : "";
    if (code !== "offline") forgetAnswer();
    return toastFail(t(code === "no_accounts" ? "noAccounts" : code === "bad_state" ? "old" : "failed"));
  }
  forgetAnswer();
  toast(t("fetching", { bank }));
  try {
    const count = await syncBanks(true);
    toast(count ? t("doneMany", { bank, count }) : t("done", { bank }));
  } catch {
    await refresh();
    toast(t("slow", { bank }));
  }
}
