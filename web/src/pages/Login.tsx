import { signal } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";
import { api, ApiFail } from "../lib/api";
import { defineCopy, lang, setLang } from "../lib/i18n";
import { signInWithPasskey } from "../lib/passkey";
import { go, Link, path } from "../lib/router";
import { signedIn } from "../lib/store";
import type { Me } from "../lib/types";
import { Button, Field, SendButton, TextInput, toast } from "../ui";
import { codeDigits, looksLikeEmail } from "./auth/code";
import { canUsePasskey, passkeyIcon, passkeyName } from "./auth/device";
import { Frame } from "./auth/Frame";
import { problem } from "./auth/problem";
import "./Login.css";

const t = defineCopy({
  sv: {
    title: "Se vad allt kostar.",
    text: "Logga in eller skapa ett gratis konto.",
    passkey: "Logga in med {name}",
    useEmail: "Fortsätt med e-post",
    emailTitle: "Vad är din e-post?",
    emailText: "Logga in eller skapa ett gratis konto. Vi skickar en kod med 6 siffror.",
    email: "E-post",
    send: "Skicka kod",
    sent: "Skickad",
    codeTitle: "Skriv koden.",
    codeText: "Vi skickade den till {email}",
    code: "6 siffror",
    signIn: "Logga in",
    resend: "Skicka en ny kod",
    wait: "Ny kod om {seconds} s",
    resent: "En ny kod är på väg.",
    help: "Kom det inget mejl? Titta i skräpposten.",
    change: "Byt e-post",
    stay: "Du är inloggad här tills du har varit borta i 1 månad. Det sparas i en kaka.",
    privacy: "Så skyddar vi dig",
    back: "Tillbaka",
  },
  en: {
    title: "See what it all costs.",
    text: "Sign in or create a free account.",
    passkey: "Sign in with {name}",
    useEmail: "Continue with email",
    emailTitle: "What is your email?",
    emailText: "Sign in or create a free account. We send you a code with 6 digits.",
    email: "Email",
    send: "Send code",
    sent: "Sent",
    codeTitle: "Type the code.",
    codeText: "We sent it to {email}",
    code: "6 digits",
    signIn: "Sign in",
    resend: "Send a new code",
    wait: "New code in {seconds} s",
    resent: "A new code is on its way.",
    help: "No email? Look in your spam folder.",
    change: "Change email",
    stay: "You stay signed in here until you have been away for 1 month. A cookie remembers it.",
    privacy: "How we protect you",
    back: "Back",
  },
});

const PLANE_MS = 1200; // lets the plane fly before the next step
const RESEND_SECONDS = 30;

const sendCode = (email: string) => api.post<void>("/api/auth/code", { email, lang: lang.value });

/** Loads the app. The first time, the short welcome on the invite page comes before it. */
function enter(user: Me) {
  void signedIn();
  go(user.onboarded ? "/" : "/invite", { replace: true });
}

// Kept while the person reads the privacy page, so that the code they were sent still has its place to go.
const step = signal<"start" | "email" | "code">("start");
const email = signal("");

export default function Login() {
  const able = canUsePasskey.value;

  useEffect(() => () => {
    if (path.value === "/privacy") return;
    step.value = "start";
    email.value = "";
  }, []);

  if (able === null) return null; // The browser answers within a few milliseconds.
  if (step.value === "code") return <CodeStep key="code" email={email.value} onChange={() => (step.value = "email")} />;
  if (step.value === "start" && able) return <StartStep key="start" onEmail={() => (step.value = "email")} />;
  return (
    <EmailStep key="email" email={email.value} onEmail={(text) => (email.value = text)} onSent={() => (step.value = "code")}
      onBack={able ? () => (step.value = "start") : undefined} />
  );
}

const Privacy = () => <Link class="auth-link login-privacy" href="/privacy">{t("privacy")}</Link>;

function Language() {
  const other = lang.value === "sv" ? "en" : "sv";
  return (
    <button type="button" class="auth-link" lang={other} onClick={() => setLang(other)}>
      {other === "en" ? "English" : "Svenska"}
    </button>
  );
}

function StartStep({ onEmail }: { onEmail: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const signIn = async () => {
    setBusy(true);
    setError("");
    try {
      enter(await signInWithPasskey());
    } catch (cause) {
      setError(problem(cause));
      setBusy(false);
    }
  };

  return (
    <Frame title={t("title")} text={t("text")} corner={<Language />} low>
      <div class="auth-actions">
        {error && <p class="auth-error" role="alert">{error}</p>}
        <Button variant="cta" icon={passkeyIcon()} full busy={busy} onClick={signIn}>{t("passkey", { name: passkeyName() })}</Button>
        <Button full onClick={onEmail}>{t("useEmail")}</Button>
      </div>
    </Frame>
  );
}

interface EmailStepProps {
  email: string;
  onEmail: (email: string) => void;
  onSent: () => void;
  onBack?: () => void;
}

function EmailStep({ email, onEmail, onSent, onBack }: EmailStepProps) {
  const [error, setError] = useState("");
  const [locked, setLocked] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    form.current?.querySelector("input")?.focus({ preventScroll: true });
    return () => clearTimeout(timer.current);
  }, []);

  const send = async () => {
    if (!looksLikeEmail(email)) {
      const cause = new ApiFail("bad_email", 0);
      setError(problem(cause));
      form.current?.querySelector("input")?.focus();
      throw cause;
    }
    setError("");
    setLocked(true);
    try {
      await sendCode(email.trim());
      timer.current = window.setTimeout(onSent, PLANE_MS);
    } catch (cause) {
      setError(problem(cause));
      setLocked(false);
      throw cause;
    }
  };

  return (
    <Frame title={t("emailTitle")} text={t("emailText")} corner={<Language />}>
      <form class="auth-actions" ref={form} onSubmit={(event) => event.preventDefault()} noValidate>
        <Field label={t("email")} error={error}>
          <TextInput type="email" name="email" value={email} onInput={onEmail} readOnly={locked} autocomplete="email"
            autocapitalize="none" spellcheck={false} enterkeyhint="send" />
        </Field>
        <SendButton label={t("send")} sentLabel={t("sent")} onSend={send} ownError />
        {onBack && <Button full disabled={locked} onClick={onBack}>{t("back")}</Button>}
      </form>
      <Privacy />
    </Frame>
  );
}

function CodeStep({ email, onChange }: { email: string; onChange: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [seconds, restart] = useCountdown(RESEND_SECONDS);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus({ preventScroll: true }), []);

  const verify = async (digits: string) => {
    if (busy || digits.length < 6) return;
    setBusy(true);
    setError("");
    try {
      enter(await api.signIn<Me>("/api/auth/verify", { email: email.trim(), code: digits, lang: lang.value }));
    } catch (cause) {
      // Keep the digits when the code itself was not the problem, so one tap tries again.
      if (cause instanceof ApiFail && cause.code === "wrong_code") setCode("");
      setError(problem(cause));
      setBusy(false);
      input.current?.focus();
    }
  };

  const type = (text: string) => {
    const digits = codeDigits(text);
    input.current!.value = digits;
    if (busy || digits === code) return;
    setCode(digits);
    void verify(digits);
  };

  const resend = async () => {
    setResending(true);
    setError("");
    try {
      await sendCode(email.trim());
      setCode("");
      restart();
      toast(t("resent"));
      input.current?.focus();
    } catch (cause) {
      setError(problem(cause));
    }
    setResending(false);
  };

  const submit = (event: Event) => {
    event.preventDefault();
    void verify(code);
  };

  return (
    <Frame title={t("codeTitle")} text={t("codeText", { email: email.trim() })}>
      <form class="auth-actions" onSubmit={submit}>
        <Field label={t("code")} error={error}>
          <TextInput ref={input} class="input login-code" name="code" inputMode="numeric" autocomplete="one-time-code"
            enterkeyhint="go" value={code} readOnly={busy} onInput={type} />
        </Field>
        <p class="login-help">{t("stay")}</p>
        <Button variant="cta" type="submit" full busy={busy} disabled={code.length < 6}>{t("signIn")}</Button>
        <Button full busy={resending} disabled={seconds > 0 || busy} onClick={resend}>
          {seconds > 0 ? t("wait", { seconds }) : t("resend")}
        </Button>
      </form>
      <div>
        <p class="login-help">{t("help")}</p>
        <button type="button" class="auth-link" disabled={busy} onClick={onChange}>{t("change")}</button>
        <Privacy />
      </div>
    </Frame>
  );
}

/** Counts by the clock, because a phone pauses timers while the person is in their mail app. */
function useCountdown(length: number): [number, () => void] {
  const [end, setEnd] = useState(() => Date.now() + length * 1000);
  const [now, setNow] = useState(Date.now);
  const left = Math.max(0, Math.ceil((end - now) / 1000));
  const running = left > 0;

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [running]);

  const restart = () => {
    setNow(Date.now());
    setEnd(Date.now() + length * 1000);
  };
  return [left, restart];
}
