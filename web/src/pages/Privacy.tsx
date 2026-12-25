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
      "Kakor håller dig inloggad tills du har varit borta i 1 månad. För det sparar vi när inloggningen senast förnyades. Vi minns i 90 dagar vilka nätverk du loggat in från, men inte själva adressen. Inga kakor för reklam.",
    device:
      "Dina kostnader sparas också på din enhet tills du loggar ut. Medan du väntar på en kod minns enheten namnet och mejladressen du skrev, i högst 10 minuter.",
    others:
      "Koder och inbjudningar skickas med Gmail. När du söker eller skriver namnet på en kostnad letar vi efter företagets logga. Är vi osäkra skickas det du skrev till Apple, men inte vem du är. Kolla minns det i upp till 90 dagar.",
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
      "Cookies keep you signed in until you have been away for 1 month. For that we save when your sign-in was last renewed. For 90 days we remember which networks you signed in from, but not the address itself. No cookies for ads.",
    device:
      "Your costs are also saved on your device until you sign out. While you wait for a code, the device remembers the name and email you typed, for 10 minutes at most.",
    others:
      "Codes and invites are sent with Gmail. When you search or name a cost, we look for the company's logo. If we are not sure, what you typed goes to Apple, but not who you are. Kolla remembers it for up to 90 days.",
    deleting: "If you delete your account, everything goes. Backups stay for up to 35 days.",
  },
});

const blocks = [
  ["lock", "costs"],
  ["people", "account"],
  ["chart", "counting"],
  ["globe", "cookies"],
  ["computer", "device"],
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
