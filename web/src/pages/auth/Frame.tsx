import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import "./Frame.css";

interface FrameProps {
  title: string;
  text?: string;
  /** Right side of the top bar: the step number or the language. */
  corner?: ComponentChildren;
  /** Places the buttons at the bottom of a phone. Not for screens where something is typed. */
  low?: boolean;
  children: ComponentChildren;
}

/** Big words first, then one thing to do. Side by side on a computer. Give it a `key` per step. */
export function Frame({ title, text, corner, low, children }: FrameProps) {
  const heading = useRef<HTMLHeadingElement>(null);

  // The button that opened this step is gone, or only the page around it has the focus, so start reading from the title.
  useEffect(() => {
    if (document.activeElement?.matches("body, main")) heading.current?.focus({ preventScroll: true });
    scrollTo(0, 0);
  }, []);

  const long = title.split(/[\s-]/).some((word) => word.length > 10);

  return (
    <div class={low ? "auth auth-low" : "auth"}>
      <header class="auth-top">
        <div class="auth-bar">
          <span class="auth-brand">Kolla</span>
          {corner}
        </div>
        <div class="auth-heading">
          <h1 class={long ? "auth-title auth-title-long" : "auth-title"} ref={heading} tabIndex={-1}>{title}</h1>
          {text && <p class="auth-text">{text}</p>}
        </div>
      </header>
      <div class="auth-body">{children}</div>
    </div>
  );
}
