import { signal } from "@preact/signals";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Loan, Purchase, Recurring } from "../lib/types";
import { Button, Icon, Sheet, Skeleton } from "../ui";
import { t } from "./add/copy";
import { kindOf, type AddKind } from "./add/logic";
import { addOpen } from "./add/open";
import { BillPicker, KindPicker, type Picked } from "./add/Pickers";
import "./AddSheet.css";

export { addOpen };

type Steps = typeof import("./add/steps");
const steps = signal<Steps | "failed" | null>(null);

// At once, but the first screen does not wait for it.
import("./add/steps").then((loaded) => { steps.value = loaded; }, () => { steps.value = "failed"; });

/** The one place to add or change anything. Mounted once in the shell. */
export function AddSheet() {
  const request = addOpen.value;
  const [seen, setSeen] = useState(request);
  const [visit, setVisit] = useState(0);
  const [kind, setKind] = useState<AddKind | undefined>(request?.kind);
  const [picked, setPicked] = useState<Picked | null>(null);

  // Every opening starts from the beginning.
  if (request !== seen) {
    setSeen(request);
    if (request) {
      setVisit(visit + 1);
      setKind(request.kind);
      setPicked(null);
    }
  }

  const { edit, draft } = request ?? {};
  const recurring = kind === "subscription" || kind === "bill";
  // A new request, so that a form left while it saves counts as closed: it says so if it fails, and does not close this step.
  const back = () => { addOpen.value = { kind: picked ? kind : undefined }; };

  const ready = steps.value;
  let content;
  if (!edit && !kind) content = <KindPicker onPick={setKind} />;
  else if (!edit && kind === "bill" && !picked) content = <BillPicker onPick={setPicked} />;
  else if (ready === "failed") content = <StepsFailed />;
  else if (!ready) content = <Skeleton height="320px" />;
  else if (edit) content = <EditForm item={edit} steps={ready} />;
  else if (kind === "loan") content = <ready.LoanForm />;
  else if (kind === "purchase") content = <ready.PurchaseForm draft={draft} />;
  else if (picked) content = <ready.RecurringForm picked={picked} />;
  else content = <ready.ServicePicker onPick={setPicked} />;

  const title = edit ? t("editTitle", { name: edit.name }) : kind ? t(kind) : t("pickTitle");
  const step = `${visit}-${kind}-${recurring && picked !== null}`;

  // A new step without a field of its own starts at the title, so that the keyboard and screen readers follow along.
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const dialog = body.current?.closest("dialog");
    if (dialog && !body.current!.contains(document.activeElement)) dialog.querySelector("h2")?.focus();
  }, [step]);

  return (
    <Sheet open={request !== null} onClose={() => { addOpen.value = null; }} title={title}>
      <div class="add" key={step} ref={body}>
        {kind && !edit && !draft && (
          <button type="button" class="add-back" onClick={back}><Icon name="back" size={22} />{t("back")}</button>
        )}
        {content}
      </div>
    </Sheet>
  );
}

function EditForm({ item, steps: { LoanForm, PurchaseForm, RecurringForm } }: { item: Recurring | Loan | Purchase; steps: Steps }) {
  switch (kindOf(item)) {
    case "loan": return <LoanForm edit={item as Loan} />;
    case "purchase": return <PurchaseForm edit={item as Purchase} />;
    default: return <RecurringForm picked={item as Recurring} edit={item as Recurring} />;
  }
}

/** Only a reload helps: Safari never asks again for a file that failed, and after an update an old file may be gone. */
function StepsFailed() {
  return (
    <>
      <p class="add-error" role="alert">{t(navigator.onLine ? "failed" : "offline")}</p>
      <Button onClick={() => location.reload()}>{t("retry")}</Button>
    </>
  );
}
