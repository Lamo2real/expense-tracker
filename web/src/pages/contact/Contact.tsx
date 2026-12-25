import { defineCopy } from "../../lib/i18n";
import { Icon } from "../../ui";
import "./Contact.css";

/** Where anyone can reach the person who runs Kolla. */
const CONTACT = "lamochi02@gmail.com";

const t = defineCopy({
  sv: { question: "Frågor eller problem? Mejla" },
  en: { question: "Questions or problems? Email" },
});

/** The address is written out, so it can be copied where no mail app opens. */
export function Contact() {
  return (
    <p class="contact">
      <Icon name="mail" />
      <span>
        {t("question")} <a href={`mailto:${CONTACT}?subject=Kolla`}>{CONTACT}</a>
      </span>
    </p>
  );
}
