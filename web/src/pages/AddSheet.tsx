import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Loan, Purchase, Recurring } from "../lib/types";
import { Icon, Sheet } from "../ui";
import { t } from "./add/copy";
import { LoanForm } from "./add/LoanForm";
import { kindOf, type AddKind } from "./add/logic";
import { addOpen } from "./add/open";
import { BillPicker, KindPicker, ServicePicker, type Picked } from "./add/Pickers";
import { PurchaseForm } from "./add/PurchaseForm";
import { RecurringForm } from "./add/RecurringForm";
import "./AddSheet.css";

export { addOpen };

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

  const edit = request?.edit;
  const recurring = kind === "subscription" || kind === "bill";
  const back = () => (picked ? setPicked(null) : setKind(undefined));

  let content;
  if (edit) content = <EditForm item={edit} />;
  else if (!kind) content = <KindPicker onPick={setKind} />;
  else if (kind === "loan") content = <LoanForm />;
  else if (kind === "purchase") content = <PurchaseForm />;
  else if (picked) content = <RecurringForm picked={picked} />;
  else if (kind === "bill") content = <BillPicker onPick={setPicked} />;
  else content = <ServicePicker onPick={setPicked} />;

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
        {kind && !edit && (
          <button type="button" class="add-back" onClick={back}><Icon name="back" size={22} />{t("back")}</button>
        )}
        {content}
      </div>
    </Sheet>
  );
}

function EditForm({ item }: { item: Recurring | Loan | Purchase }) {
  switch (kindOf(item)) {
    case "loan": return <LoanForm edit={item as Loan} />;
    case "purchase": return <PurchaseForm edit={item as Purchase} />;
    default: return <RecurringForm picked={item as Recurring} edit={item as Recurring} />;
  }
}
