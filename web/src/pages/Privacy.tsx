import { defineCopy } from "../lib/i18n";
import { Link } from "../lib/router";
import { Icon, type IconName } from "../ui";
import { Contact } from "./contact/Contact";
import { Frame } from "./auth/Frame";
import { forEveryone } from "./profile/shortcuts";
import "./Privacy.css";

const t = defineCopy({
  sv: {
    title: "Så skyddar vi dig",
    back: "Till Kolla",
    costs: "Dina kostnader är dina. Den som driver Kolla ser dem aldrig i appen.",
    account: "Den som driver Kolla ser ditt namn, din e-post, vilken dag kontot skapades och om det är på.",
    counting:
      "Vi räknar hur många som använder Kolla. Vi sparar att du är räknad den här månaden, och första veckan att du har kommit igång. Det tas bort strax efter. Vi räknar också tryck på Ladda ner. Du kan stänga av det i Profil.",
    phone:
      "Du kan låta mobilen skicka dina köp till Kolla. Då får vi butik och belopp varje gång du betalar. Väljer du bankens notiser får vi texten i dem. Bara du ser det i appen. Det tas bort när du har lagt till eller tagit bort köpet, senast efter 30 dagar.",
    cookies:
      "Kakor håller dig inloggad tills du har varit borta i 1 månad. För det sparar vi när inloggningen senast förnyades. Vi minns i 90 dagar vilka nätverk du loggat in från, men inte själva adressen. Inga kakor för reklam.",
    device:
      "Det du lägger in sparas också på din enhet tills du loggar ut. Medan du väntar på en kod minns enheten namnet och mejladressen du skrev, i högst 10 minuter. Text du delar till Kolla från en annan app finns på enheten tills Kolla har läst den.",
    others:
      "Koder och inbjudningar skickas med Gmail. Den 1:a skickar vi förra månadens kostnader till din e-post, och tar bort avsändarens kopia direkt. Du kan stänga av det i Profil. När du söker eller skriver namnet på en kostnad letar vi efter företagets logga. Då kan det du skrev skickas till Apple, men inte vem du är. Kolla minns det i upp till 90 dagar.",
    deleting: "Raderar du kontot försvinner allt. Säkerhetskopior finns kvar i upp till 35 dagar.",
  },
  en: {
    title: "How we protect you",
    back: "To Kolla",
    costs: "Your costs are yours. The person who runs Kolla never sees them in the app.",
    account: "The person who runs Kolla sees your name, your email, the day your account was made and whether it is on.",
    counting:
      "We count how many people use Kolla. We save that you are counted this month, and in your first week that you got started. It is removed soon after. We also count taps on Download. You can turn it off in Profile.",
    phone:
      "You can let your phone send your payments to Kolla. Then we get the shop and the amount each time you pay. If you choose your bank's notifications, we get the text in them. Only you see it in the app. It is removed when you have added or removed the payment, after 30 days at the latest.",
    cookies:
      "Cookies keep you signed in until you have been away for 1 month. For that we save when your sign-in was last renewed. For 90 days we remember which networks you signed in from, but not the address itself. No cookies for ads.",
    device:
      "What you add is also saved on your device until you sign out. While you wait for a code, the device remembers the name and email you typed, for 10 minutes at most. Text you share to Kolla from another app stays on the device until Kolla has read it.",
    others:
      "Codes and invites are sent with Gmail. On the 1st we email you last month's costs, and remove the sender's copy right away. You can turn it off in Profile. When you search or name a cost, we look for the company's logo. What you typed can then go to Apple, but not who you are. Kolla remembers it for up to 90 days.",
    deleting: "If you delete your account, everything goes. Backups stay for up to 35 days.",
  },
});

const blocks = [
  ["lock", "costs"],
  ["people", "account"],
  ["chart", "counting"],
  ["phone", "phone"],
  ["globe", "cookies"],
  ["computer", "device"],
  ["mail", "others"],
  ["trash", "deleting"],
] as const satisfies [IconName, string][];
const shown = blocks.filter(([, text]) => text !== "phone" || forEveryone);

/** Open to everyone, also signed out. When the app saves or sends something new, this text must say so. */
export default function Privacy() {
  return (
    <Frame title={t("title")} corner={<Link class="privacy-back" href="/"><Icon name="back" />{t("back")}</Link>}>
      <ul class="privacy-list">
        {shown.map(([icon, text]) => (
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
