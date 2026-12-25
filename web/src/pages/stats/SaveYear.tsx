import { useState } from "preact/hooks";
import { api } from "../../lib/api";
import { onAppleHomeScreen } from "../../lib/device";
import type { LoanRow, State } from "../../lib/types";
import { Button, toastFail } from "../../ui";
import { t } from "./copy";
import { yearFile } from "./file";

async function save(file: File): Promise<void> {
  // The home screen app on an iPhone has no downloads. Its share sheet can save to Files.
  if (onAppleHomeScreen && navigator.canShare?.({ files: [file] })) {
    return navigator.share({ files: [file] }).catch((error: Error) => {
      if (error.name !== "AbortError") throw error; // closing the sheet is not a problem
    });
  }
  const url = URL.createObjectURL(file);
  Object.assign(document.createElement("a"), { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000); // Safari reads it a moment later
}

/** Everything in the year on screen, whatever is filtered. The file is made here, so nothing new is sent. */
export function SaveYear({ data }: { data: State }) {
  const [busy, setBusy] = useState(false);
  const year = String(data.overview.year);

  const saveYear = async () => {
    setBusy(true);
    try {
      const paid = data.loans.filter((l) => l.start.slice(0, 4) <= year && l.summary.payoff_month.slice(0, 4) >= year);
      const loans = await Promise.all(paid.map(async (loan) => ({
        loan, rows: (await api.get<{ rows: LoanRow[] }>(`/api/loans/${encodeURIComponent(loan.id)}/schedule`)).rows,
      })));
      await save(new File([yearFile(data, loans)], `Kolla-${year}.csv`, { type: "text/csv" }));
    } catch {
      toastFail(t("saveFail"));
    } finally {
      setBusy(false);
    }
  };

  return <div class="stats-save"><Button icon="download" busy={busy} onClick={saveYear}>{t("save", { year })}</Button></div>;
}
