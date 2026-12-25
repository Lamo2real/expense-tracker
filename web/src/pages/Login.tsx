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
import { Contact } from "./contact/Contact";
import { PhoneInstall } from "./install/PhoneInstall";
import { canUsePasskey, offerPasskey, passkeyIcon, passkeyName } from "./auth/device";
import { Frame } from "./auth/Frame";
import { problem } from "./auth/problem";
import { forgetSentCode, loadSentCode, saveSentCode } from "./auth/sentCode";
import "./Login.css";

const t = defineCopy({
  sv: {
    title: "Se vad allt kostar.",
    back: "Tillbaka",
    choose: "Logga in eller skapa konto",
    signInText: "Ny här? Välj Skapa konto.",
    join: "Skapa konto",
    joinText: "Det är gratis.",
    name: "Ditt namn",
    nameMissing: "Skriv ditt namn.",
    joinHint: "Vi skickar en kod med 6 siffror hit.",
    passkey: "Logga in med {name}",
    useEmail: "Fortsätt med e-post",
    emailTitle: "Vad är din e-post?",
    emailText: "Vi skickar en kod med 6 siffror.",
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
  },
  en: {
    title: "See what it all costs.",
    back: "Back",
    choose: "Sign in or create an account",
    signInText: "New here? Choose Create account.",
    join: "Create account",
    joinText: "It is free.",
    name: "Your name",
    nameMissing: "Write your name.",
    joinHint: "We send a code with 6 digits here.",
    passkey: "Sign in with {name}",
    useEmail: "Continue with email",
    emailTitle: "What is your email?",
    emailText: "We send you a code with 6 digits.",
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
  },
});

const PLANE_MS = 1200; // lets the plane fly before the next step
const RESEND_SECONDS = 30;

const sendCode = (email: string) => api.post<void>("/api/auth/code", { email, lang: lang.value });

/** Loads the app. The first time, the short welcome on the invite page comes before it. */
function enter(user: Me) {
  void signedIn();
  go(user.onboarded && !offerPasskey.value ? "/" : "/invite", { replace: true });
}

// Kept while the person reads the privacy page, and on the device while they fetch the code from their email,
// so that the code they were sent still has its place to go.
const waiting = loadSentCode();
const step = signal<"start" | "email" | "code">(waiting ? "code" : "start");
const joining = signal(waiting?.joining ?? false); // "Create account" is chosen
const email = signal(waiting?.email ?? "");
const name = signal(waiting?.name ?? "");
const sentAt = signal(waiting?.at ?? 0);
const sending = signal(false); // a code is on its way to `email`, so nothing may change until the next step
const fixing = signal(false); // came back to correct the address

function codeSent() {
  sentAt.value = Date.now();
  saveSentCode({ email: email.value.trim(), name: name.value.trim(), joining: joining.value, at: sentAt.value });
}

/** A code signs in or creates the account, whichever is right, so nobody is stopped by the wrong choice. */
export default function Login() {
  useEffect(() => () => {
    if (path.value === "/privacy") return;
    forgetSentCode();
    step.value = "start";
    joining.value = false;
    email.value = "";
    name.value = "";
  }, []);

  if (canUsePasskey.value === null) return null; // The browser answers within a few milliseconds.
  if (step.value === "code") return <CodeStep key="code" onChange={() => {
    forgetSentCode();
    fixing.value = true;
    step.value = joining.value || !canUsePasskey.value ? "start" : "email";
  }} />;
  if (step.value === "email") {
    return (
      <Frame key="email" title={t("emailTitle")} text={t("emailText")} corner={<Language />}>
        <EmailForm onBack={() => (step.value = "start")} />
        <Privacy />
      </Frame>
    );
  }
  return (
    <Frame key="start" title={t("title")} text={t(joining.value ? "joinText" : "signInText")} corner={<Language />}>
      <Modes />
      {joining.value ? <EmailForm key="join" join /> : canUsePasskey.value ? <PasskeyButtons /> : <EmailForm key="email" />}
      <PhoneInstall calm />
      <Privacy />
    </Frame>
  );
}

const Privacy = () => (
  <>
    <Link class="auth-link login-privacy" href="/privacy">{t("privacy")}</Link>
    <Contact />
  </>
);

function Language() {
  const other = lang.value === "sv" ? "en" : "sv";
  return (
    <button type="button" class="auth-link" lang={other} onClick={() => setLang(other)}>
      {other === "en" ? "English" : "Svenska"}
    </button>
  );
}

function Modes() {
  const mode = (join: boolean, label: string) => (
    <button type="button" aria-pressed={joining.value === join} disabled={sending.value} onClick={() => (joining.value = join)}>{label}</button>
  );
  return (
    <div class="login-modes" role="group" aria-label={t("choose")}>
      {mode(false, t("signIn"))}
      {mode(true, t("join"))}
    </div>
  );
}

function PasskeyButtons() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const signIn = async () => {
    setBusy(true);
    setError("");
    try {
      const user = await signInWithPasskey();
      offerPasskey.value = false;
      enter(user);
    } catch (cause) {
      const newcomer = cause instanceof ApiFail && ["cancelled", "passkey_failed"].includes(cause.code);
      setError(newcomer ? `${problem(cause)} ${t("signInText")}` : problem(cause));
      setBusy(false);
    }
  };

  return (
    <div class="auth-actions">
      {error && <p class="auth-error" role="alert">{error}</p>}
      <Button variant="cta" icon={passkeyIcon()} full busy={busy} onClick={signIn}>{t("passkey", { name: passkeyName() })}</Button>
      <Button full disabled={busy} onClick={() => (step.value = "email")}>{t("useEmail")}</Button>
    </div>
  );
}

interface EmailFormProps {
  /** Also asks for a name. */
  join?: boolean;
  onBack?: () => void;
}

function EmailForm({ join, onBack }: EmailFormProps) {
  const [nameError, setNameError] = useState("");
  const [error, setError] = useState("");
  const locked = sending.value;
  const form = useRef<HTMLFormElement>(null);
  const sent = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  const next = () => {
    sending.value = false;
    step.value = "code";
  };

  useEffect(() => {
    if (onBack || fixing.value) form.current?.querySelector<HTMLInputElement>("[name=email]")?.focus({ preventScroll: true });
    fixing.value = false;
    return () => {
      clearTimeout(timer.current);
      form.current = null;
      sending.value = false;
      if (sent.current && path.value === "/privacy") next(); // the code waits when they come back
    };
  }, []);

  const send = async () => {
    const noName = join && !name.value.trim();
    const cause = looksLikeEmail(email.value) ? null : new ApiFail("bad_email", 0);
    setNameError(noName ? t("nameMissing") : "");
    setError(cause ? problem(cause) : "");
    if (noName || cause) {
      form.current?.querySelector<HTMLInputElement>(noName ? "[name=name]" : "[name=email]")?.focus();
      throw cause ?? new ApiFail("bad_name", 0);
    }
    sending.value = true;
    try {
      await sendCode(email.value.trim());
      sent.current = true;
      if (form.current || path.value === "/privacy") codeSent();
      if (form.current) timer.current = window.setTimeout(next, PLANE_MS);
      else if (path.value === "/privacy") next();
    } catch (cause) {
      setError(problem(cause));
      sending.value = false;
      throw cause;
    }
  };

  // Enter in the name goes on to the email, as the phone's key says.
  const toEmail = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.isComposing || email.value) return;
    event.preventDefault();
    form.current?.querySelector<HTMLInputElement>("[name=email]")?.focus();
  };

  return (
    <form class="auth-actions" ref={form} onSubmit={(event) => event.preventDefault()} noValidate>
      {join && (
        <Field label={t("name")} error={nameError}>
          <TextInput name="name" value={name.value} onInput={(text) => { name.value = text; setNameError(""); }} readOnly={locked}
            autocomplete="given-name" maxLength={80} enterkeyhint="next" onKeyDown={toEmail} />
        </Field>
      )}
      <Field label={t("email")} hint={join ? t("joinHint") : undefined} error={error}>
        <TextInput type="email" name="email" value={email.value} onInput={(text) => { email.value = text; setError(""); }} readOnly={locked}
          autocomplete="email" autocapitalize="none" spellcheck={false} enterkeyhint="send" />
      </Field>
      <SendButton label={t("send")} sentLabel={t("sent")} onSend={send} ownError />
      {onBack && <Button full disabled={locked} onClick={onBack}>{t("back")}</Button>}
    </form>
  );
}

function CodeStep({ onChange }: { onChange: () => void }) {
  const address = email.value.trim();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [seconds, restart] = useCountdown(sentAt.value + RESEND_SECONDS * 1000);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus({ preventScroll: true }), []);

  const verify = async (digits: string) => {
    if (busy || digits.length < 6) return;
    setBusy(true);
    setError("");
    try {
      const user = await api.signIn<Me>("/api/auth/verify", { email: address, code: digits, lang: lang.value });
      // An account that has a name keeps it. If this fails, the welcome asks for the name.
      if (joining.value && !user.name) await api.put("/api/me", { name: name.value.trim() }).catch(() => {});
      offerPasskey.value = canUsePasskey.value === true;
      enter(user);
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
      await sendCode(address);
      if (step.value !== "code") return; // signed in from another tab meanwhile
      codeSent();
      setCode("");
      restart(sentAt.value + RESEND_SECONDS * 1000);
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
    <Frame title={t("codeTitle")} text={t("codeText", { email: address })}>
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
        <button type="button" class="auth-link" disabled={busy || resending} onClick={onChange}>{t("change")}</button>
        <Privacy />
      </div>
    </Frame>
  );
}

/** Counts by the clock, because a phone pauses timers while the person is in their mail app. */
function useCountdown(until: number): [number, (until: number) => void] {
  const [end, setEnd] = useState(until);
  const [now, setNow] = useState(Date.now);
  const left = Math.max(0, Math.ceil((end - now) / 1000));
  const running = left > 0;

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [running]);

  const restart = (next: number) => {
    setNow(Date.now());
    setEnd(next);
  };
  return [left, restart];
}
