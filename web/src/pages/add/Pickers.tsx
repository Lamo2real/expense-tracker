import { installState } from "../../lib/install";
import { phoneBrowser } from "../../lib/platform";
import type { Category } from "../../lib/types";
import { Icon, type IconName } from "../../ui";
import { t } from "./copy";
import { BILLS, type AddKind } from "./logic";

/** What the person chose before typing a price. An empty name means they must write one. */
export interface Picked { name: string; category: Category; service: string | null }

const KINDS: { kind: AddKind; icon: IconName }[] = [
  { kind: "subscription", icon: "subscriptions" },
  { kind: "bill", icon: "home" },
  { kind: "loan", icon: "loans" },
  { kind: "purchase", icon: "costs" },
];

export function KindPicker({ onPick }: { onPick: (kind: AddKind) => void }) {
  const { platform, installed } = installState.value;
  const canShare = platform === "android" && installed && phoneBrowser(platform, navigator.userAgent, screen) !== "android-firefox";
  return (
    <>
      <ul class="add-kinds">
        {KINDS.map(({ kind, icon }) => (
          <li key={kind}>
            <button type="button" class="add-kind" onClick={() => onPick(kind)}>
              <Icon name={icon} size={36} />
              <span class="add-kind-name">{t(kind)}</span>
              <span class="add-kind-text">{t(`${kind}Text`)}</span>
            </button>
          </li>
        ))}
      </ul>
      {canShare && <p class="add-note">{t("shareTip")}</p>}
    </>
  );
}

export function BillPicker({ onPick }: { onPick: (picked: Picked) => void }) {
  return (
    <ul class="add-bills">
      {BILLS.map(({ id, category }) => (
        <li key={id}>
          <button type="button" class="add-bill"
            onClick={() => onPick({ name: id === "otherBill" ? "" : t(id), category, service: null })}>
            <Icon name={category} size={28} />
            <span>{t(id)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
