import { useState } from "preact/hooks";
import { inDesktopApp, installState } from "../../lib/install";
import type { DesktopSystem } from "../../lib/types";
import { Icon, type IconName, Sheet } from "../../ui";
import { t } from "./copy";
import { DOWNLOADS, downloadStarted, useAvailable } from "./Install";

const SYSTEMS: { system: DesktopSystem; name: string }[] = [
  { system: "mac", name: "Mac" },
  { system: "windows", name: "Windows" },
  { system: "linux", name: "Linux" },
];

/** Always there, also when Kolla is installed here: people have more than one device. */
export function Devices() {
  const [open, setOpen] = useState(false);
  const { platform } = installState.value;
  const phone = platform === "ios" || platform === "android"; // cannot use the files for computers
  return (
    <>
      <button type="button" class="profile-link" onClick={() => setOpen(true)}>{t("otherDevice")}</button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t("otherDevice")}>
        <ul class="profile-rows">
          {phone
            ? <li><OpenThere icon="computer" name={t("computers")} text={t("computersText")} /></li>
            : SYSTEMS.map((row) => <li key={row.system}><Computer {...row} /></li>)}
          <li><OpenThere icon="phone" name={t("phones")} text={t("phonesText")} /></li>
        </ul>
      </Sheet>
    </>
  );
}

function OpenThere({ icon, name, text }: { icon: IconName; name: string; text: string }) {
  return (
    <div class="profile-row">
      <span class="profile-row-icon"><Icon name={icon} /></span>
      <span class="profile-row-main">
        <span class="profile-row-name">{name}</span>
        <span class="profile-muted">{text}</span>
      </span>
    </div>
  );
}

function Computer({ system, name }: { system: DesktopSystem; name: string }) {
  const file = DOWNLOADS[system];
  const available = useAvailable(file.href);
  const [started, setStarted] = useState(false);
  const row = (
    <>
      <span class="profile-row-icon"><Icon name="computer" /></span>
      <span class="profile-row-main">
        <span class="profile-row-name">{name}</span>
        {available === false && <span class="profile-muted">{t("downloadMissing")}</span>}
      </span>
    </>
  );
  if (!available) return <div class="profile-row">{row}</div>;
  // Kolla's own app does not save files. It opens a new window in the browser, which does.
  const how = inDesktopApp ? { target: "_blank" } : { download: file.name };
  const start = () => {
    setStarted(true);
    downloadStarted(system);
  };
  return (
    <>
      <a class="profile-row" href={file.href} {...how} aria-label={t(file.label)} onClick={start}>
        {row}
        <Icon name="download" />
      </a>
      <p class="profile-row-note" role="status">{started && t(file.note)}</p>
    </>
  );
}
