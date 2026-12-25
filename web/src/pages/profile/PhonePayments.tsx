import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { api } from "../../lib/api";
import { mutate, refresh, state } from "../../lib/store";
import type { State } from "../../lib/types";
import { Button, Icon, Sheet, toast, toastFail } from "../../ui";
import { t } from "./copy";
import { shortcuts } from "./shortcuts";
import "../install/PhoneInstall.css";

const ASK_MS = 3000;
const ASKS = 40; // two minutes

const canTurnOn = shortcuts.tap !== "" && /iPhone/.test(navigator.userAgent);

/** Shown at once, also when the refresh after it fails. */
function show(phone: State["phone"]) {
  if (state.value) state.value = { ...state.value, phone };
}

/** Lets the iPhone send payments to Kolla by itself. It can be turned off on every device. */
export function PhonePayments({ phone = "off" }: { phone: State["phone"] }) {
  const [busy, setBusy] = useState<"on" | "off" | null>(null);
  const [key, setKey] = useState<string | null>(null);
  if (phone === "off" && !canTurnOn) return null;

  const run = async (what: "on" | "off", change: () => Promise<void>) => {
    setBusy(what);
    try {
      await mutate(change);
    } catch {
      toastFail(t("failed"));
    } finally {
      setBusy(null);
    }
  };
  // The key is made before the steps show, because Safari may refuse to copy something that has to be fetched first.
  const turnOn = () => run("on", async () => {
    const made = await api.post<{ key: string }>("/api/waiting/key", {});
    show("new");
    setKey(made.key);
  });
  const turnOff = () => run("off", async () => {
    await api.del("/api/waiting/key");
    show("off");
    document.querySelector("main")?.focus({ preventScroll: true }); // the button that had the focus is gone
  });

  return (
    <section class="profile-phone" aria-labelledby="profile-phone">
      <h2 id="profile-phone">{t("phonePay")}</h2>
      {phone === "on" ? <p class="profile-on"><Icon name="check" size={22} />{t("phonePayOn")}</p> : <p class="profile-muted">{t("phonePayText")}</p>}
      {canTurnOn && (
        <Button variant={phone === "on" ? "quiet" : "cta"} full busy={busy === "on"} disabled={busy === "off"} onClick={turnOn}>
          {t(phone === "on" ? "phonePayAgain" : "phonePayStart")}
        </Button>
      )}
      {phone !== "off" && (
        <Button full busy={busy === "off"} disabled={busy === "on"} onClick={turnOff}>{t("phonePayStop")}</Button>
      )}
      <Sheet open={key !== null} onClose={() => setKey(null)} title={t("phonePay")}>
        {key && <Steps value={key} done={phone === "on"} />}
      </Sheet>
    </section>
  );
}

function Steps({ value, done }: { value: string; done: boolean }) {
  // The first run of the shortcut reaches the server, not this page, so the page asks.
  useEffect(() => {
    if (done) return;
    let asks = 0;
    let asking = false; // a slow answer must not be overtaken by the next
    const timer = setInterval(async () => {
      if (++asks >= ASKS) clearInterval(timer);
      if (asking) return;
      asking = true;
      await refresh();
      asking = false;
    }, ASK_MS);
    return () => clearInterval(timer);
  }, [done]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast(t("keyCopied"));
    } catch {
      toastFail(t("keyCopyFailed"));
    }
  };

  if (done) return <p class="profile-on" role="status"><Icon name="check" size={28} />{t("phonePayDone")}</p>;
  return (
    <>
      <p>{t("phonePayNeeds")}</p>
      <ol class="install-steps" role="list">
        <Step number={1} title={t("step1")}>
          <Button variant="cta" onClick={copy}>{t("copy")}</Button>
        </Step>
        <Step number={2} title={t("step2")} text={t("step2Text")}>
          <a class="btn btn-cta" href={shortcuts.tap} target="_blank" rel="noreferrer"><span>{t("open")}</span></a>
        </Step>
        <Step number={3} title={t("step3")} text={t("step3Text")} />
        <Step number={4} title={t("step4")} text={t("step4Text")} />
      </ol>
      {shortcuts.bank && (
        <div class="profile-phone-bank">
          <h3>{t("bankCard")}</h3>
          <p>{t("bankCardText")}</p>
          <a class="btn btn-quiet btn-full" href={shortcuts.bank} target="_blank" rel="noreferrer"><span>{t("bankCardOpen")}</span></a>
        </div>
      )}
    </>
  );
}

interface StepProps { number: number; title: string; text?: string; children?: ComponentChildren }

function Step({ number, title, text, children }: StepProps) {
  return (
    <li>
      <span class="install-number">{number}</span>
      <div>
        <h3>{title}</h3>
        {text && <p>{text}</p>}
        {children}
      </div>
    </li>
  );
}
