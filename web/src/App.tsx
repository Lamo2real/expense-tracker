import { signal } from "@preact/signals";
import type { ComponentType } from "preact";
import { useEffect, useErrorBoundary, useRef, useState } from "preact/hooks";
import { keepAnswer, syncBanks } from "./lib/bank";
import { dayString, today } from "./lib/date";
import { lang, t } from "./lib/i18n";
import { go, Link, path } from "./lib/router";
import { readShared } from "./lib/share";
import { me, refresh, session, stale, start, state } from "./lib/store";
import type { AddRequest } from "./pages/add/open";
import { Button, Icon, toastFail, Toasts, type IconName } from "./ui";

type Page = "home" | "costs" | "stats" | "profile" | "people" | "users" | "privacy" | "login" | "invite";

const routes: Record<string, Page> = {
  "/": "home",
  "/costs": "costs",
  "/stats": "stats",
  "/stats/app": "users",
  "/profile": "profile",
  "/people": "people",
  "/privacy": "privacy",
  "/login": "login",
  "/invite": "invite",
};

const loaders: Record<Page, () => Promise<{ default: ComponentType }>> = {
  home: () => import("./pages/Home"),
  costs: () => import("./pages/Costs"),
  stats: () => import("./pages/Stats"),
  profile: () => import("./pages/Profile"),
  people: () => import("./pages/People"),
  users: () => import("./pages/OwnerStats"),
  privacy: () => import("./pages/Privacy"),
  login: () => import("./pages/Login"),
  invite: () => import("./pages/Invite"),
};

/** Everyone else is sent home. The server refuses them too. */
const ownerPages: Page[] = ["people", "users"];

const loaded = signal<Partial<Record<Page, ComponentType>>>({});

async function load(page: Page) {
  if (loaded.value[page]) return;
  const { default: Component } = await loaders[page]();
  loaded.value = { ...loaded.value, [page]: Component };
}

const addSheet = signal<ComponentType | null>(null);

async function loadAddSheet() {
  const sheet = await import("./pages/AddSheet");
  addSheet.value = sheet.AddSheet;
  return sheet;
}

const opening = signal(false);
let addFailed = false;

async function openAdd(prepare: () => Promise<AddRequest> | AddRequest = () => ({})) {
  opening.value = true;
  try {
    const [sheet, request] = await Promise.all([loadAddSheet(), prepare()]);
    sheet.addOpen.value = request;
  } catch {
    if (addFailed) return location.reload(); // Safari never asks again for a file that failed
    addFailed = true;
    toastFail(t("failedText"));
  }
  opening.value = false;
}

keepAnswer(); // before the address changes

const offline = signal(!navigator.onLine);
const TRY_AGAIN_MS = 15_000;

/** How long Kolla is away before it asks for news. Someone whose phone sends payments has often just paid. */
const awayMs = () => ((state.value?.phone ?? "off") === "off" ? 60_000 : 5000);

/** Where this visitor may be: the path itself, or the page to send them to. */
function allowed(current: string): string {
  if (current === "/invite" || current === "/privacy") return current;
  if (session.value === "out") return "/login";
  if (session.value !== "in") return current;
  const page = routes[current];
  if (me.value?.onboarded === false) return "/invite"; // the welcome
  if (!page || page === "login" || (ownerPages.includes(page) && me.value?.role !== "owner")) return "/";
  return current;
}

export function App() {
  const target = allowed(path.value);
  const page = routes[target];
  const open = target === "/invite" || target === "/login" || target === "/privacy";
  const signedIn = session.value === "in";
  const nav = signedIn && !open;

  useEffect(() => {
    if (target !== path.value) go(target, { replace: true });
  }, [target, path.value]);

  useEffect(() => {
    document.documentElement.lang = lang.value;
  }, [lang.value]);

  // Fetch the other pages while nothing else happens, so that every tap answers at once.
  useEffect(() => {
    if (!signedIn) return;
    const timer = setTimeout(() => {
      const pages: Page[] = ["home", "costs", "stats", "profile"];
      if (me.value?.role === "owner") pages.push(...ownerPages);
      void Promise.allSettled([loadAddSheet(), ...pages.map(load)]);
    }, 800);
    return () => clearTimeout(timer);
  }, [signedIn]);

  // Text shared from another Android app opens the add form, filled in.
  useEffect(() => {
    if (!nav) return;
    void readShared().then((shared) => {
      if (shared) void openAdd(async () => (await import("./pages/waiting/shared")).sharedRequest(shared));
    });
  }, [nav]);

  // Back from the bank, perhaps by way of the sign-in. Then, and at every start, new purchases are fetched.
  useEffect(() => {
    if (!nav) return;
    void import("./pages/bank/finish").then(({ finishBank }) => finishBank()).then(() => syncBanks()).catch(() => {});
  }, [nav]);

  useEffect(() => {
    let hiddenAt = Date.now();
    const update = () => {
      offline.value = !navigator.onLine;
      if (navigator.onLine && session.value === "in") void refresh();
      if (navigator.onLine && session.value === "failed") void start();
    };
    // A window can stay open past midnight, and a computer that sleeps misses a long timer.
    const newDay = () => {
      if (today.value === dayString()) return false;
      today.value = dayString();
      if (session.value === "in") void refresh();
      return true;
    };
    // Around midnight the server can be a little behind, and then answers with the old month. Ask again until it is the new one.
    let asked = 0;
    const tick = () => {
      if (newDay()) asked = Date.now();
      else if (session.value === "in" && state.value!.overview.current_month < today.value.slice(0, 7) && Date.now() - asked > 5 * 60_000) {
        asked = Date.now();
        void refresh();
      }
    };
    const clock = setInterval(tick, 60_000);
    const visible = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (newDay()) return;
      else if (Date.now() - hiddenAt > awayMs() && session.value === "in") void refresh().then(() => syncBanks()).catch(() => {});
    };
    addEventListener("online", update);
    addEventListener("offline", update);
    document.addEventListener("visibilitychange", visible);
    addEventListener("focus", newDay);
    return () => {
      clearInterval(clock);
      removeEventListener("focus", newDay);
      removeEventListener("online", update);
      removeEventListener("offline", update);
      document.removeEventListener("visibilitychange", visible);
    };
  }, []);

  // The device can say it is online while Kolla cannot be reached, so ask until it can.
  const unreachable = signedIn && stale.value;
  useEffect(() => {
    if (!unreachable) return;
    let trying = false; // a slow try must not be overtaken by the next
    const timer = setInterval(async () => {
      if (trying || document.hidden) return;
      trying = true;
      await refresh();
      trying = false;
    }, TRY_AGAIN_MS);
    return () => clearInterval(timer);
  }, [unreachable]);

  let content;
  if (page && (open || signedIn)) content = <Screen key={page} page={page} />;
  else if (session.value === "failed") content = <Failed onRetry={start} />;
  else content = <Loading />;

  const AddSheet = addSheet.value;
  return (
    <div class={nav ? "app app-with-nav" : "app"}>
      {nav && <Nav current={target} />}
      <div class="app-body">
        {(offline.value || unreachable) && (
          <p class="app-offline" role="status">
            {t(offline.value ? "offline" : "unreachable")}
          </p>
        )}
        {content}
      </div>
      {nav && AddSheet && <AddSheet />}
      <Toasts />
    </div>
  );
}

let firstScreen = true;

function Screen({ page }: { page: Page }) {
  const [failed, setFailed] = useState(false);
  const [error] = useErrorBoundary((cause) => console.error(cause));
  const main = useRef<HTMLElement>(null);
  const Component = loaded.value[page];

  useEffect(() => {
    load(page).catch(() => setFailed(true));
  }, [page]);

  // Move screen readers and the keyboard to the new page, but leave a page's own focus alone.
  useEffect(() => {
    if (!Component) return;
    if (!firstScreen && !main.current?.contains(document.activeElement)) main.current?.focus({ preventScroll: true });
    firstScreen = false;
  }, [Component]);

  const title = page === "login" || page === "invite" ? "Kolla" : `${t(page)} - Kolla`;
  useEffect(() => {
    document.title = title;
  }, [title]);

  // Reloading also fetches the newest version, when an old file is gone after an update.
  if (error || failed) return <Failed onRetry={() => location.reload()} />;
  if (!Component) return <Loading />;
  return (
    <main class="app-main" ref={main} tabIndex={-1}>
      <Component />
    </main>
  );
}

function Loading() {
  return (
    <div class="app-loading" role="status">
      <span class="app-loading-text">{t("loading")}</span>
    </div>
  );
}

function Failed({ onRetry }: { onRetry: () => void }) {
  return (
    <main class="app-failed">
      <h1>{t("failedTitle")}</h1>
      <p>{t("failedText")}</p>
      <Button variant="cta" onClick={onRetry}>{t("retry")}</Button>
    </main>
  );
}

function Nav({ current }: { current: string }) {
  const item = (href: string, icon: IconName, label: string) => (
    <li>
      <Link class="app-nav-item" href={href} aria-label={label} title={label} aria-current={current === href || (href !== "/" && current.startsWith(`${href}/`)) ? "page" : undefined}>
        <Icon name={icon} size={26} />
      </Link>
    </li>
  );
  return (
    <nav class="app-nav" aria-label={t("menu")}>
      <ul class="app-nav-side">
        {item("/", "home", t("home"))}
        {item("/costs", "costs", t("costs"))}
      </ul>
      <button class="app-nav-add" type="button" aria-label={t("add")} title={t("add")}
        aria-busy={opening.value} onClick={() => openAdd()}>
        <Icon name="plus" size={28} />
      </button>
      <ul class="app-nav-side">
        {item("/stats", "chart", t("stats"))}
        {me.value?.role === "owner" && item("/people", "people", t("people"))}
        {item("/profile", "person", t("profile"))}
      </ul>
    </nav>
  );
}
