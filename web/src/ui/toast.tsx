import { effect, signal } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";
import { failed } from "../lib/sound";
import { session } from "../lib/store";
import { t } from "./copy";

interface Options { undo?: () => void }
interface Toast extends Options { id: number; message: string }
const current = signal<Toast | null>(null);
let count = 0;

// The next person who signs in must not see it, or undo what someone else did.
effect(() => { if (session.value !== "in") current.value = null; });

/** One at a time: a new message replaces the old one. */
export function toast(message: string, { undo }: Options = {}) {
  if (undo && session.value !== "in") return; // the answer came after signing out
  current.value = { id: ++count, message, undo };
}

/** For something that went wrong: the same message box, with the fail sound. */
export function toastFail(message: string, options?: Options) {
  toast(message, options);
  failed();
}

/**
 * Read aloud by screen readers. Every open sheet has its own, because nothing outside the sheet can be heard.
 * The key makes the same message twice in a row new, so that it is read again.
 */
export function ToastStatus() {
  const item = current.value;
  return <span class="sr-only" role="status">{item && <span key={item.id}>{item.message}</span>}</span>;
}

/** Mounted once in the shell. A popover, so it shows above open sheets. */
export function Toasts() {
  const item = current.value;
  const box = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!item) return setHeld(false);
    const el = box.current!;
    el.showPopover();
    return () => el.hidePopover();
  }, [item]);

  useEffect(() => {
    if (!item || held) return;
    const timer = setTimeout(() => { current.value = null; }, item.undo ? 12_000 : 5000);
    return () => clearTimeout(timer);
  }, [item, held]);

  const undo = () => {
    current.value = null;
    setHeld(false);
    item?.undo?.();
    // The button goes away, so the keyboard continues from the page.
    if (box.current!.contains(document.activeElement)) document.querySelector("main")?.focus({ preventScroll: true });
  };

  // Tab may need many steps to the button. In a text field the same keys undo the typing.
  useEffect(() => {
    if (!item?.undo) return;
    const press = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "z" || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
      if ((event.target as Element).matches("input:not([type=radio], [type=checkbox]), textarea, select")) return;
      event.preventDefault();
      undo();
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, [item]);

  return (
    <>
      <ToastStatus />
      <div ref={box} popover="manual" class="toast"
        onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}
        onFocusIn={() => setHeld(true)} onFocusOut={() => setHeld(false)}>
        <span aria-hidden="true">{item?.message}</span>
        {item?.undo && <button type="button" class="toast-undo" aria-keyshortcuts="Control+Z Meta+Z" onClick={undo}>{t("undo")}</button>}
      </div>
    </>
  );
}
