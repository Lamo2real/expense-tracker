import { useEffect, useState } from "preact/hooks";
import { installState, markDownloaded, promptInstall, wasDownloaded } from "../../lib/install";
import { Button, Icon, Sheet } from "../../ui";
import { t } from "./copy";

const DOWNLOADS = {
  mac: { href: "/downloads/Kolla.dmg", name: "Kolla.dmg", label: "downloadMac", warning: "warnMac" },
  windows: { href: "/downloads/Kolla-Setup.exe", name: "Kolla-Setup.exe", label: "downloadWindows", warning: "warnWindows" },
} as const;

/** The Mac and Windows apps are built separately, so the file may not be there yet. */
function useAvailable(href: string | undefined): boolean {
  const [found, setFound] = useState(false);
  useEffect(() => {
    if (!href) return;
    fetch(href, { method: "HEAD" }).then(
      // A missing file may be answered with the app's own page.
      (r) => setFound(r.ok && !r.headers.get("content-type")?.includes("text/html")),
      () => {},
    );
  }, [href]);
  return found;
}

/** Nothing when Kolla is already installed, or when this device has no way to install it. */
export function Install() {
  const [guide, setGuide] = useState(false);
  const [again] = useState(wasDownloaded); // read once, so the advice about the first start stays after the click
  const { installed, canPrompt, platform } = installState.value;
  const phone = platform === "ios" || platform === "android";
  const download = platform === "mac" || platform === "windows" ? DOWNLOADS[platform] : null;
  const available = useAvailable(installed ? undefined : download?.href);
  const file = available ? download : null;
  if (installed || (!phone && !file && !canPrompt)) return null;
  if (file && again) {
    return <p class="profile-install-again"><a href={file.href} download={file.name}>{t("downloadAgain")}</a></p>;
  }

  return (
    <section class="profile-install" aria-labelledby="profile-install">
      <div class="profile-install-text">
        <h2 id="profile-install">{t(phone ? "installPhone" : "installComputer")}</h2>
        <p>{t(phone ? "installPhoneText" : "installComputerText")}</p>
      </div>
      <div class="profile-install-action">
        {file ? (
          <a class="btn btn-cta btn-full" href={file.href} download={file.name} onClick={markDownloaded}>
            <Icon name="download" size={22} />
            <span>{t(file.label)}</span>
          </a>
        ) : platform === "ios" ? (
          <Button variant="cta" full onClick={() => setGuide(true)}>{t("installShow")}</Button>
        ) : canPrompt ? (
          <Button variant="cta" full icon="download" onClick={() => void promptInstall()}>{t("installAdd")}</Button>
        ) : (
          <p class="profile-install-menu">{t("installMenu")}</p>
        )}
      </div>
      {file && <p class="profile-install-note">{t(file.warning)}</p>}
      {platform === "ios" && (
        <Sheet open={guide} onClose={() => setGuide(false)} title={t("installPhone")}>
          <IosGuide />
        </Sheet>
      )}
    </section>
  );
}

function IosGuide() {
  return (
    <ol class="profile-steps">
      <li>
        <div class="profile-shot profile-shot-bar" aria-hidden="true">
          <Icon name="chevron-left" />
          <span class="profile-shot-mark"><Icon name="share" size={28} /></span>
          <span class="profile-shot-dots"><Icon name="other" /></span>
        </div>
        <h3><span class="num">1</span>{t("iosStep1")}</h3>
        <p class="profile-muted">{t("iosStep1Text")}</p>
      </li>
      <li>
        <div class="profile-shot profile-shot-menu" aria-hidden="true">
          <span>{t("iosCopy")}</span>
          <span class="profile-shot-mark">
            {t("iosAdd")}
            <span class="profile-shot-plus"><Icon name="plus" size={16} /></span>
          </span>
        </div>
        <h3><span class="num">2</span>{t("iosStep2")}</h3>
        <p class="profile-muted">{t("iosStep2Text")}</p>
      </li>
    </ol>
  );
}
