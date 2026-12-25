import { useEffect, useState } from "preact/hooks";
import { runsAsApp, installState, markInstalled, promptInstall } from "../../lib/install";
import { phoneBrowser } from "../../lib/platform";
import { Button, Icon, Sheet, toast, toastFail, type IconName } from "../../ui";
import { t } from "./copy";
import { STEPS, type Picture } from "./steps";
import "./PhoneInstall.css";

const phone = () => {
  const { platform } = installState.value;
  return platform === "ios" || platform === "android" ? platform : null;
};
const words = () => {
  const ios = phone() === "ios";
  return { home: t(ios ? "homeIos" : "homeAndroid"), browser: ios ? "Safari" : "Chrome" };
};

/**
 * How to put Kolla on the phone's home screen. Only on phones and tablets, and gone once it is there.
 * `calm`: beside something more important, like signing in.
 */
export function PhoneInstall({ calm }: { calm?: boolean }) {
  const [open, setOpen] = useState(false);
  const { installed, canPrompt } = installState.value;
  // The card is gone, and with it the button that had the focus.
  useEffect(() => {
    if (installed && document.activeElement === document.body) document.querySelector("main")?.focus({ preventScroll: true });
  }, [installed]);
  if (!phone() || installed) return null;
  return (
    <section class="install" aria-labelledby="install-title">
      <img src="/icons/icon-192.png" alt="" width="56" height="56" />
      <div>
        <h2 id="install-title">{t("title", words())}</h2>
        <p>{t("text")}</p>
      </div>
      <Button variant={calm ? "quiet" : "cta"} full onClick={() => (canPrompt ? void promptInstall() : setOpen(true))}>
        {t(canPrompt ? "add" : "show")}
      </Button>
      <Guide open={open} onClose={() => setOpen(false)} />
    </section>
  );
}

/** For someone who said it was added when it was not. Never inside the app itself. */
export function PhoneInstallAgain() {
  const [open, setOpen] = useState(false);
  if (!phone() || !installState.value.installed || runsAsApp()) return null;
  return (
    <>
      <button type="button" class="install-again" onClick={() => setOpen(true)}>{t("again", words())}</button>
      <Guide open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function Guide({ open, onClose }: { open: boolean; onClose: () => void }) {
  const platform = phone();
  if (!platform) return null;
  const browser = phoneBrowser(platform, navigator.userAgent, screen);
  const inside = browser === "ios-inside" || browser === "android-inside";
  const done = () => {
    onClose();
    markInstalled();
    toast(t("doneText", words()));
  };
  return (
    <Sheet open={open} onClose={onClose} title={t("title", words())}>
      <ol class="install-steps" role="list">
        {STEPS[browser].map(({ picture, title, text }, index) => (
          <li key={title}>
            <span class="install-number">{index + 1}</span>
            <div>
              <h3>{t(title, words())}</h3>
              <p>{t(text, words())}</p>
              {picture === "copy" && <CopyLink />}
            </div>
            <Shot picture={picture} />
          </li>
        ))}
      </ol>
      {!inside && <Button full icon="check" onClick={done}>{t("done")}</Button>}
    </Sheet>
  );
}

function CopyLink() {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.origin);
      toast(t("copied"));
    } catch {
      toastFail(t("copyFailed"));
    }
  };
  return (
    <>
      <p class="install-link">{location.host}</p>
      <Button variant="cta" onClick={copy}>{t("copy")}</Button>
    </>
  );
}

const icons: Partial<Record<Picture, IconName>> = { lines: "lines", dots: "other", "dots-up": "other", share: "share", add: "add-box", more: "chevron-down", browser: "globe", paste: "paste" };

/** What to look for on the phone. The words beside it say the same. */
function Shot({ picture }: { picture: Picture }) {
  if (picture === "copy") return null;
  if (picture === "app") return <img src="/icons/icon-192.png" alt="" width="56" height="56" />;
  const icon = icons[picture];
  return (
    <span class={`install-shot${icon ? "" : " install-shot-word"}${picture === "dots-up" ? " install-shot-up" : ""}`} aria-hidden="true">
      {icon ? <Icon name={icon} size={28} /> : t(picture === "install" ? "installWord" : "addWord")}
    </span>
  );
}
