import { t } from "./copy";

/** Tells screen readers how many companies a search found. Null while there is nothing to tell. */
export function HitCount({ count }: { count: number | null }) {
  const text = count === null ? "" : count === 0 ? t("noHits") : count === 1 ? t("hit") : t("hits", { count });
  return <span class="sr-only" role="status">{text}</span>;
}
