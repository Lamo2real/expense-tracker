import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { t } from "./copy";
import { Icon } from "./Icon";
import type { IconName } from "./icons";
import { toastFail } from "./toast";

interface ButtonProps {
  variant?: "cta" | "quiet" | "danger";
  busy?: boolean;
  icon?: IconName;
  type?: "button" | "submit";
  onClick?: (event: MouseEvent) => void;
  disabled?: boolean;
  full?: boolean;
  children: ComponentChildren;
}

export function Button({ variant = "quiet", busy = false, icon, type = "button", onClick, disabled, full, children }: ButtonProps) {
  // While busy the button keeps focus, so it ignores clicks instead of being disabled.
  const click = (event: MouseEvent) => (busy ? event.preventDefault() : onClick?.(event));
  return (
    <button type={type} class={`btn btn-${variant}${full ? " btn-full" : ""}`} disabled={disabled}
      aria-busy={busy} aria-disabled={busy} onClick={click}>
      {busy ? <span class="spinner" /> : icon && <Icon name={icon} size={22} />}
      <span>{children}</span>
    </button>
  );
}

const SENT_MS = 2600;

interface SendButtonProps {
  onSend: () => Promise<void>;
  label: string;
  sentLabel: string;
  disabled?: boolean;
  /** The page says itself what went wrong, so no general message is shown. */
  ownError?: boolean;
}

/** The plane flies only after onSend resolved. A failure shows a toast and the button is ready again. */
export function SendButton({ onSend, label, sentLabel, disabled, ownError }: SendButtonProps) {
  const [state, setState] = useState<"idle" | "busy" | "sent" | "failed">("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const send = async () => {
    if (state === "busy" || state === "sent") return;
    setState("busy");
    try {
      await onSend();
      setState("sent");
      timer.current = window.setTimeout(() => setState("idle"), SENT_MS);
    } catch {
      setState("failed");
      if (!ownError) toastFail(t("failed"));
    }
  };

  const sent = state === "sent";
  return (
    <>
      {/* "submit", so that Enter in a form presses it too. */}
      <button type="submit" class="btn btn-cta btn-full send" data-state={state} disabled={disabled && !sent}
        aria-busy={state === "busy"} aria-disabled={state === "busy" || sent} onClick={send}>
        <span class="send-face send-idle" aria-hidden={sent}>
          <span class="send-x"><span class="send-y"><Icon name="plane" size={22} /></span></span>
          <span class="send-label">{label}</span>
        </span>
        <span class="send-face send-done" aria-hidden={!sent}>
          <Icon name="check" size={22} />
          <span>{sentLabel}</span>
        </span>
      </button>
      <span class="sr-only" role="status">{sent ? sentLabel : state === "failed" && !ownError ? t("failed") : ""}</span>
    </>
  );
}
