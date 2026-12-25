import { useEffect, useState } from "preact/hooks";
import { api } from "../../lib/api";
import { installState, markDownloaded, promptInstall, wasDownloaded } from "../../lib/install";
import type { DesktopSystem } from "../../lib/types";
import { Button, Icon, Sheet } from "../../ui";
import { t } from "./copy";

export const DOWNLOADS = {
  mac: { href: "/downloads/Kolla.dmg", name: "Kolla.dmg", label: "downloadMac", note: "warnMac" },
  windows: { href: "/downloads/Kolla-Setup.exe", name: "Kolla-Setup.exe", label: "downloadWindows", note: "warnWindows" },
  linux: { href: "/downloads/Kolla.deb", name: "Kolla.deb", label: "downloadLinux", note: "noteLinux" },
} as const satisfies Record<DesktopSystem, object>;

/** The file is what matters, so nothing waits for the count and nobody hears that it failed. */
export function downloadStarted(system: DesktopSystem) {
  if (system === installState.value.platform) markDownloaded();
  api.post("/api/downloads", { system }).catch(() => {});
}

/** The computer apps are built separately, so the file may not be there yet. null until we know. */
export function useAvailable(href: string | undefined): boolean | null {
  const [found, setFound] = useState<boolean | null>(null);
  useEffect(() => {
    if (!href) return;
    fetch(href, { method: "HEAD" }).then(
      // A missing file may be answered with the app's own page.
      (r) => setFound(r.ok && !r.headers.get("content-type")?.includes("text/html")),
      () => setFound(false),
    );
  }, [href]);
  return found;
}

/** Nothing when Kolla is already installed, or when this device has no way to install it. */
export function Install() {
  const [guide, setGuide] = useState(false);
  const [again] = useState(wasDownloaded); // read once, so the box stays after the click
  const { installed, canPrompt, platform } = installState.value;
  const phone = platform === "ios" || platform === "android";
  const download = platform === "mac" || platform === "windows" || platform === "linux" ? { system: platform, ...DOWNLOADS[platform] } : null;
  const available = useAvailable(installed ? undefined : download?.href);
  const file = available ? download : null;
  // Nothing until we know whether the file is there, so that the button does not change under the finger.
  if (installed || (download && available === null) || (!phone && !file && !canPrompt)) return null;
  // Kolla.deb does not suit every Linux, so the browser's own way stays beside it.
  const fromBrowser = file?.system === "linux" && canPrompt && (
    <Button full onClick={() => void promptInstall()}>{t("installBrowser")}</Button>
  );
  if (file && again) {
    return (
      <>
        <p class="profile-install-again">
          <a class="profile-link" href={file.href} download={file.name} onClick={() => downloadStarted(file.system)}>{t("downloadAgain")}</a>
        </p>
        <p class="profile-install-note">{t(file.note)}</p>
        {fromBrowser}
      </>
    );
  }

  return (
    <section class="profile-install" aria-labelledby="profile-install">
      <div class="profile-install-text">
        <h2 id="profile-install">{t(phone ? "installPhone" : "installComputer")}</h2>
        <p>{t(phone ? "installPhoneText" : "installComputerText")}</p>
      </div>
      <div class="profile-install-action">
        {file ? (
          <a class="btn btn-cta btn-full" href={file.href} download={file.name} onClick={() => downloadStarted(file.system)}>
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
        {fromBrowser}
      </div>
      {file && <p class="profile-install-note">{t(file.note)}</p>}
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
