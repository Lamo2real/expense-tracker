import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { sheetOpened } from "../lib/router";
import { Button } from "./Button";
import { t } from "./copy";
import { keepOpener, returnFocus } from "./focus";
import { Icon } from "./Icon";
import { ToastStatus } from "./toast";

const EXIT_MS = 260; // --mid

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ComponentChildren;
}

export function Sheet({ open, onClose, title, children }: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const pressedBackdrop = useRef(false);
  const typedIn = useRef<Element | null>(null);
  const [asking, setAsking] = useState(false);
  const typingIn = useRef<Element | null>(null); // where to go on after "keep typing"
  // A tap beside the sheet is easily a mistake, so it must not throw away a half-filled form.
  // A form that has been saved or left is no longer in the page.
  const leave = () => (typedIn.current?.isConnected ? setAsking(true) : onClose());
  const goBack = () => {
    typingIn.current = document.activeElement;
    leave();
  };
  const latestGoBack = useRef(goBack);
  latestGoBack.current = goBack;

  // The last content stays while the sheet slides away, then unmounts so the next open starts fresh.
  const [mounted, setMounted] = useState(open);
  const content = useRef({ title, children });
  if (open) content.current = { title, children };
  if (open && !mounted) setMounted(true);

  useLayoutEffect(() => {
    const el = dialog.current!;
    if (!open) {
      if (el.open) el.close(); // the browser gives focus back to the opener
      returnFocus();
      const timer = setTimeout(() => setMounted(false), EXIT_MS);
      return () => clearTimeout(timer);
    }
    typedIn.current = null;
    typingIn.current = null;
    setAsking(false);
    keepOpener();
    el.showModal();
    if (!el.querySelector("[autofocus]")) heading.current?.focus();
    const closed = sheetOpened(() => latestGoBack.current());
    const unfollow = followKeyboard(el);
    return () => {
      closed();
      unfollow?.();
    };
  }, [open]);

  useEffect(() => {
    if (!asking && typingIn.current instanceof HTMLElement) typingIn.current.focus();
  }, [asking]);

  useEffect(() => {
    const el = dialog.current!;
    return () => el.close();
  }, []);

  return (
    <dialog ref={dialog} class="sheet" aria-label={content.current.title}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        goBack();
      }}
      onClose={(e) => {
        // This comes a moment late, when a quick next tap can have opened it again.
        if (e.target === e.currentTarget && open && !e.currentTarget.open) onClose();
      }}
      onInput={(e) => {
        const field = e.target as HTMLInputElement;
        if (field.type !== "search") typedIn.current = field.form ?? field;
      }}
      onPointerDown={(e) => {
        pressedBackdrop.current = e.target === e.currentTarget;
        if (pressedBackdrop.current) typingIn.current = document.activeElement; // the press itself moves the focus
      }}
      onClick={(e) => {
        if (pressedBackdrop.current && e.target === e.currentTarget) leave();
      }}>
      {(open || mounted) && (
        <div class="sheet-panel">
          <header class="sheet-head">
            <h2 ref={heading} tabIndex={-1}>{content.current.title}</h2>
            <button type="button" class="sheet-close" aria-label={t("close")} title={t("close")} onClick={onClose}>
              <Icon name="close" />
            </button>
          </header>
          <div class="sheet-body">{content.current.children}</div>
          <ToastStatus />
          {open && asking && (
            <ConfirmSheet open onClose={() => setAsking(false)} onConfirm={onClose}
              title={t("discardTitle")} text={t("discardText")} confirmLabel={t("discard")} cancelLabel={t("keep")} />
          )}
        </div>
      )}
    </dialog>
  );
}

/** Phone keyboards cover the page without resizing it: lift the sheet and shrink it to what is visible. */
function followKeyboard(el: HTMLDialogElement) {
  const view = window.visualViewport;
  if (!view) return;
  const place = () => {
    const zoomed = view.scale > 1.01;
    const covered = zoomed ? 0 : Math.max(0, window.innerHeight - view.height - view.offsetTop);
    el.style.setProperty("--keyboard", `${covered}px`);
    el.style.setProperty("--visible", zoomed ? "100dvh" : `${view.height}px`);
  };
  const resized = () => {
    place();
    const focused = document.activeElement;
    if (focused instanceof HTMLInputElement && el.contains(focused)) focused.scrollIntoView({ block: "nearest" });
  };
  place();
  view.addEventListener("resize", resized);
  view.addEventListener("scroll", place);
  return () => {
    view.removeEventListener("resize", resized);
    view.removeEventListener("scroll", place);
  };
}

interface ConfirmSheetProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  text: string;
  confirmLabel: string;
  cancelLabel?: string;
}

/** The caller closes it, normally at the end of onConfirm. */
export function ConfirmSheet({ open, onClose, onConfirm, title, text, confirmLabel, cancelLabel = t("cancel") }: ConfirmSheetProps) {
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <p class="confirm-text">{text}</p>
      <div class="confirm-actions">
        <Button variant="danger" full busy={busy} onClick={confirm}>{confirmLabel}</Button>
        <Button full onClick={onClose}>{cancelLabel}</Button>
      </div>
    </Sheet>
  );
}
