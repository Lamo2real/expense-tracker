import { defineCopy } from "../lib/i18n";
import { Link } from "../lib/router";
import { Icon, type IconName } from "../ui";
import { Contact } from "./contact/Contact";
import { Frame } from "./auth/Frame";
import "./Privacy.css";

const t = defineCopy({
  sv: {
    title: "Så skyddar vi dig",
    back: "Till Kolla",
    costs: "Dina kostnader är dina. Den som driver Kolla ser dem aldrig i appen.",
    account: "Den som driver Kolla ser ditt namn, din e-post, vilken dag kontot skapades och om det är på.",
    counting:
      "Vi räknar hur många som använder Kolla. Vi sparar att du är räknad den här månaden, och första veckan att du har kommit igång. Det tas bort strax efter. Vi räknar också tryck på Ladda ner. Du kan stänga av det i Profil.",
    cookies:
      "Kakor håller dig inloggad tills du har varit borta i 1 månad. För det sparar vi när inloggningen senast förnyades. Inga kakor för reklam.",
    others:
      "Koder och inbjudningar skickas med Gmail. Söker du efter ett företag vi inte känner till skickas sökordet till Apple, men inget om dig. Kolla minns dina sökningar i upp till 90 dagar.",
    deleting: "Raderar du kontot försvinner allt. Säkerhetskopior finns kvar i upp till 35 dagar.",
  },
  en: {
    title: "How we protect you",
    back: "To Kolla",
    costs: "Your costs are yours. The person who runs Kolla never sees them in the app.",
    account: "The person who runs Kolla sees your name, your email, the day your account was made and whether it is on.",
    counting:
      "We count how many people use Kolla. We save that you are counted this month, and in your first week that you got started. It is removed soon after. We also count taps on Download. You can turn it off in Profile.",
    cookies:
      "Cookies keep you signed in until you have been away for 1 month. For that we save when your sign-in was last renewed. No cookies for ads.",
    others:
      "Codes and invites are sent with Gmail. If you search for a company we do not know, the search word goes to Apple, but nothing about you. Kolla remembers your searches for up to 90 days.",
    deleting: "If you delete your account, everything goes. Backups stay for up to 35 days.",
  },
});

const blocks = [
  ["lock", "costs"],
  ["people", "account"],
  ["chart", "counting"],
  ["globe", "cookies"],
  ["mail", "others"],
  ["trash", "deleting"],
] as const satisfies [IconName, string][];

/** Open to everyone, also signed out. When the app saves or sends something new, this text must say so. */
export default function Privacy() {
  return (
    <Frame title={t("title")} corner={<Link class="privacy-back" href="/"><Icon name="back" />{t("back")}</Link>}>
      <ul class="privacy-list">
        {blocks.map(([icon, text]) => (
          <li key={text}>
            <Icon name={icon} size={28} />
            <p>{t(text)}</p>
          </li>
        ))}
      </ul>
      <Contact />
    </Frame>
  );
}
