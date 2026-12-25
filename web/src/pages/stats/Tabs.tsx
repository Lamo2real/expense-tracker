import { defineCopy } from "../../lib/i18n";
import { Link, path } from "../../lib/router";
import { me } from "../../lib/store";
import { Icon, type IconName } from "../../ui";

const t = defineCopy({
  sv: { label: "Välj statistik", mine: "Mina kostnader", users: "Användare" },
  en: { label: "Choose statistics", mine: "My costs", users: "Users" },
});

/** The owner's own costs, and how many use Kolla. Nobody else has a second page to go to. */
export function StatsTabs() {
  if (me.value?.role !== "owner") return null;
  const tab = (href: string, icon: IconName, label: string) => (
    <Link href={href} aria-current={path.value === href ? "page" : undefined}>
      <Icon name={icon} size={20} />{label}
    </Link>
  );
  return (
    <nav class="stats-tabs" aria-label={t("label")}>
      {tab("/stats", "person", t("mine"))}
      {tab("/stats/app", "people", t("users"))}
    </nav>
  );
}
