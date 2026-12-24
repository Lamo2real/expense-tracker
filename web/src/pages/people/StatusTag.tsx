import { Icon } from "../../ui";
import { t } from "./copy";
import { statusIcon, type Status } from "./model";

export function StatusTag({ status }: { status: Status }) {
  return (
    <span class="people-tag" data-status={status}>
      <Icon name={statusIcon[status]} size={16} />
      {t(status)}
    </span>
  );
}
