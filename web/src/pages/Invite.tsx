import { useEffect, useState } from "preact/hooks";
import { api, ApiFail } from "../lib/api";
import { defineCopy, setLang, t as common } from "../lib/i18n";
import { go } from "../lib/router";
import { me, session, signedIn, start } from "../lib/store";
import type { Lang, Me } from "../lib/types";
import { Button, Skeleton } from "../ui";
import { offerPasskey } from "./auth/device";
import { Frame } from "./auth/Frame";
import { Onboarding, PasskeyStep } from "./auth/Onboarding";
import { problem } from "./auth/problem";
import { forgetSentCode } from "./auth/sentCode";
import "./Invite.css";

const t = defineCopy({
  sv: {
    loading: "Öppnar din inbjudan",
    hello: "Hej {name}!",
    helloText: "Du är inbjuden till Kolla. Här ser du vad allt kostar, varje månad.",
    email: "Du loggar in med {email}",
    private: "I appen är det bara du som ser dina pengar.",
    accept: "Kom igång",
    goneTitle: "Länken fungerar inte längre.",
    goneText: "Den är för gammal eller redan använd. Det gör inget: du kan logga in eller skapa ett gratis konto med din e-post.",
    next: "Fortsätt",
    failedTitle: "Vi kom inte fram.",
    retry: "Försök igen",
  },
  en: {
    loading: "Opening your invite",
    hello: "Hi {name}!",
    helloText: "You are invited to Kolla. Here you see what everything costs, every month.",
    email: "You sign in with {email}",
    private: "In the app, only you see your money.",
    accept: "Get started",
    goneTitle: "This link no longer works.",
    goneText: "It is too old or already used. That is fine: you can sign in or create a free account with your email.",
    next: "Continue",
    failedTitle: "We could not get through.",
    retry: "Try again",
  },
});

interface Invitation { name: string; email: string; lang: Lang }

/** Takes the secret out of the address bar, so it is not left in the history or in a screenshot. */
function takeToken(): string | null {
  const token = location.hash.slice(1);
  if (token) history.replaceState(null, "", location.pathname);
  return token || null;
}

const isGone = (error: unknown) => error instanceof ApiFail && error.code === "invite_invalid";

/** Opened from the invite email. Also shows the welcome to anyone who signed in for the first time in another way. */
export default function Invite() {
  const [token, setToken] = useState(takeToken);
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [welcome, setWelcome] = useState(false);
  const [gone, setGone] = useState(false); // the server refused the link

  const refused = () => {
    setGone(true);
    setToken(null);
  };

  // A second link opened in the same tab only changes the hash.
  useEffect(() => {
    const change = () => {
      const next = takeToken();
      if (!next) return;
      setInvitation(null);
      setError(null);
      setWelcome(false);
      setGone(false);
      setToken(next);
    };
    addEventListener("hashchange", change);
    return () => removeEventListener("hashchange", change);
  }, []);

  useEffect(() => {
    if (!token || invitation || error) return;
    let current = true;
    api.post<Invitation>("/api/invite/peek", { token }).then(
      (found) => {
        if (!current) return;
        setLang(found.lang);
        setInvitation(found);
      },
      (cause) => {
        if (!current) return;
        if (isGone(cause)) refused();
        else setError(cause);
      },
    );
    return () => {
      current = false;
    };
  }, [token, invitation, error]);

  // Without a link that works, someone who is signed in just continues.
  const user = me.value;
  useEffect(() => {
    if (token || welcome || !user || (offerPasskey.value && user.onboarded)) return;
    if (user.onboarded) go("/", { replace: true });
    else {
      offerPasskey.value = false; // the welcome asks
      setWelcome(true);
    }
  }, [token, welcome, user, offerPasskey.value]);

  if (welcome && user) return <Onboarding key={user.id} />;
  // The effect above sends them on.
  if (!token && user?.onboarded && offerPasskey.value) return <PasskeyStep onDone={() => (offerPasskey.value = false)} />;

  if (error) return <Failed key="failed" text={problem(error)} onRetry={() => setError(null)} />;
  if (token && invitation) {
    return <Hello key="hello" token={token} invitation={invitation} onUsed={() => setToken(null)} onRefused={refused} />;
  }
  if (!token && session.value === "failed") {
    return <Failed key="failed" text={problem(new ApiFail("offline", 0))} onRetry={() => void start()} />;
  }
  if (!token && session.value === "out" && !gone) return <ToLogin />;
  if (!token && session.value === "out") {
    return (
      <Frame key="gone" title={t("goneTitle")} text={t("goneText")} low>
        <Button variant="cta" full onClick={() => go("/login")}>{t("next")}</Button>
      </Frame>
    );
  }
  return (
    <div class="invite-loading" role="status" aria-label={token ? t("loading") : common("loading")}>
      <Skeleton width="70%" height="3.5rem" />
      <Skeleton width="90%" />
      <Skeleton width="60%" />
    </div>
  );
}

/** Signed out during the welcome, or a reload after the link left the address bar. No link failed, so nothing is said about one. */
function ToLogin() {
  useEffect(() => {
    offerPasskey.value = false;
    go("/login", { replace: true });
  }, []);
  return null;
}

interface HelloProps {
  token: string;
  invitation: Invitation;
  onUsed: () => void;
  /** The link is too old or was used before. What comes next depends on who is signed in. */
  onRefused: () => void;
}

function Hello({ token, invitation, onUsed, onRefused }: HelloProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const accept = async () => {
    setBusy(true);
    setError("");
    try {
      await api.signIn<Me>("/api/invite/accept", { token, name: invitation.name });
      forgetSentCode(); // perhaps asked for before the invite was found
      await signedIn();
      onUsed();
    } catch (cause) {
      if (isGone(cause)) return onRefused();
      setError(problem(cause));
      setBusy(false);
    }
  };

  return (
    <Frame title={t("hello", { name: invitation.name.split(" ")[0]! })} text={t("helloText")} low>
      <div class="invite-email">
        <p>{t("email", { email: invitation.email })}</p>
        <p>{t("private")}</p>
      </div>
      <div class="auth-actions">
        {error && <p class="auth-error" role="alert">{error}</p>}
        <Button variant="cta" full busy={busy} onClick={accept}>{t("accept")}</Button>
      </div>
    </Frame>
  );
}

function Failed({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <Frame title={t("failedTitle")} text={text} low>
      <Button variant="cta" full onClick={onRetry}>{t("retry")}</Button>
    </Frame>
  );
}
