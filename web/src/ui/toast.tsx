import { signal } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";
import { t } from "./copy";

interface Toast { message: string; undo?: () => void }
const current = signal<Toast | null>(null);

/** One at a time: a new message replaces the old one. */
export function toast(message: string, { undo }: { undo?: () => void } = {}) {
  current.value = { message, undo };
}

/** Read aloud by screen readers. Every open sheet has its own, because nothing outside the sheet can be heard. */
export function ToastStatus() {
  return <span class="sr-only" role="status">{current.value?.message}</span>;
}

/** Mounted once in the shell. A popover, so it shows above open sheets. */
export function Toasts() {
  const item = current.value;
  const box = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!item) return;
    const el = box.current!;
    el.showPopover();
    return () => el.hidePopover();
  }, [item]);

  useEffect(() => {
    if (!item || held) return;
    const timer = setTimeout(() => { current.value = null; }, item.undo ? 8000 : 5000);
    return () => clearTimeout(timer);
  }, [item, held]);

  const undo = () => {
    current.value = null;
    setHeld(false);
    item?.undo?.();
  };

  return (
    <>
      <ToastStatus />
      <div ref={box} popover="manual" class="toast"
        onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}
        onFocusIn={() => setHeld(true)} onFocusOut={() => setHeld(false)}>
        <span aria-hidden="true">{item?.message}</span>
        {item?.undo && <button type="button" class="toast-undo" onClick={undo}>{t("undo")}</button>}
      </div>
    </>
  );
}
