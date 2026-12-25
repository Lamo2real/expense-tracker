import { useEffect, useRef, useState } from "preact/hooks";
import { api, ApiFail, newId } from "../../lib/api";
import { dayString } from "../../lib/date";
import { money } from "../../lib/format";
import { defineCopy } from "../../lib/i18n";
import { createPasskey } from "../../lib/passkey";
import { go } from "../../lib/router";
import { me, mutate, session, start, state } from "../../lib/store";
import type { Category, Me, Recurring, RecurringInput } from "../../lib/types";
import { Button, Choice, Field, MoneyInput, TextInput } from "../../ui";
import { canUsePasskey, passkeyIcon, passkeyName } from "./device";
import { Frame } from "./Frame";
import { problem } from "./problem";
import "./Onboarding.css";

const t = defineCopy({
  sv: {
    skip: "Hoppa över",
    next: "Spara",
    step: "{step} av 3",
    nameTitle: "Vad heter du?",
    name: "Ditt namn",
    passkeyTitle: "Slipp koder.",
    passkeyText: "Nästa gång loggar du in med {name}. Gör det bara på din egen enhet.",
    passkey: "Använd {name}",
    passkeyFailed: "Det gick inte. Försök igen eller tryck på Hoppa över.",
    incomeTitle: "Vad får du varje månad?",
    incomeText: "Då ser du vad som blir kvar.",
    income: "Pengar in, efter skatt",
    incomeHint: "Bara du ser det i appen.",
    costTitle: "Lägg in en kostnad.",
    costText: "Börja med en. Resten tar du sen.",
    what: "Vad är det?",
    rent: "Hyra",
    electricity: "El",
    phone: "Mobil",
    insurance: "Försäkring",
    other: "Annat",
    costName: "Vad heter det?",
    amount: "Hur mycket varje månad?",
    add: "Lägg till",
    doneTitle: "Nu har du koll.",
    doneText: "{name} kostar {amount} i månaden.",
    year: "på ett år",
    open: "Visa mina kostnader",
  },
  en: {
    skip: "Skip",
    next: "Save",
    step: "{step} of 3",
    nameTitle: "What is your name?",
    name: "Your name",
    passkeyTitle: "Skip the codes.",
    passkeyText: "Next time you sign in with {name}. Only do this on your own device.",
    passkey: "Use {name}",
    passkeyFailed: "That did not work. Try again, or press Skip.",
    incomeTitle: "What do you get each month?",
    incomeText: "Then you see what is left.",
    income: "Money in, after tax",
    incomeHint: "Only you see it in the app.",
    costTitle: "Add one cost.",
    costText: "Start with one. Add the rest later.",
    what: "What is it?",
    rent: "Rent",
    electricity: "Electricity",
    phone: "Phone",
    insurance: "Insurance",
    other: "Other",
    costName: "What is it called?",
    amount: "How much each month?",
    add: "Add",
    doneTitle: "You are all set.",
    doneText: "{name} costs {amount} a month.",
    year: "in a year",
    open: "Show my costs",
  },
});

type Step = "name" | "passkey" | "income" | "cost" | "done";

/** Runs a save and keeps its busy and error state. */
function useSave(explain = problem) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (cause) {
      setError(explain(cause));
    }
    setBusy(false);
  };
  return { busy, error, save };
}

/** The first minutes in Kolla. Every question can be skipped, except a missing name. */
export function Onboarding() {
  const afterName = (): Step => (canUsePasskey.value && !me.value?.has_passkey ? "passkey" : "income");
  const [step, setStep] = useState<Step>(() => (me.value && !me.value.name ? "name" : afterName()));
  const [cost, setCost] = useState<Recurring | null>(null);
  const [leaving, setLeaving] = useState(false);

  const finish = async () => {
    setLeaving(true);
    // If this fails the welcome shows once more at the next sign-in, which is better than being stuck here.
    await mutate(() => api.put<Me>("/api/me", { onboarded: true })).catch(() => {});
    if (state.value) state.value = { ...state.value, me: { ...state.value.me, onboarded: true } };
    if (session.value !== "in") void start();
    go("/", { replace: true });
  };

  switch (step) {
    case "name":
      return <NameStep key={step} onDone={() => setStep(afterName())} />;
    case "passkey":
      return <PasskeyStep key={step} onDone={() => setStep("income")} />;
    case "income":
      return <IncomeStep key={step} onDone={() => setStep("cost")} />;
    case "cost":
      return (
        <CostStep key={step} leaving={leaving} onSkip={finish}
          onAdded={(added) => {
            setCost(added);
            setStep("done");
          }} />
      );
    case "done":
      return cost && <DoneStep key={step} cost={cost} leaving={leaving} onOpen={finish} />;
  }
}

/** For a step with one field: ready to type in at once. The label says what is asked. */
function useFirstField() {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => form.current!.querySelector("input")!.focus({ preventScroll: true }), []);
  return form;
}

function NameStep({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const { busy, error, save } = useSave();
  const form = useFirstField();
  const submit = (event: Event) => {
    event.preventDefault();
    void save(async () => {
      await mutate(() => api.put<Me>("/api/me", { name: name.trim() }));
      onDone();
    });
  };
  return (
    <Frame title={t("nameTitle")}>
      <form class="auth-actions" ref={form} onSubmit={submit}>
        <Field label={t("name")} error={error}>
          <TextInput value={name} onInput={setName} autocomplete="given-name" maxLength={80} enterkeyhint="done" />
        </Field>
        <Button variant="cta" type="submit" full busy={busy} disabled={!name.trim()}>{t("next")}</Button>
      </form>
    </Frame>
  );
}

const passkeyProblem = (cause: unknown) =>
  cause instanceof ApiFail && ["cancelled", "passkey_failed"].includes(cause.code) ? t("passkeyFailed") : problem(cause);

/** Also shown on its own, after a sign-in with a code. */
export function PasskeyStep({ onDone }: { onDone: () => void }) {
  const { busy, error, save } = useSave(passkeyProblem);
  const add = () =>
    save(async () => {
      try {
        await mutate(createPasskey);
      } catch (cause) {
        // This device already has one, which is just what we wanted.
        if (!(cause instanceof ApiFail && cause.code === "passkey_exists")) throw cause;
      }
      onDone();
    });
  return (
    <Frame title={t("passkeyTitle")} text={t("passkeyText", { name: passkeyName() })} low>
      <div class="auth-actions">
        {error && <p class="auth-error" role="alert">{error}</p>}
        <Button variant="cta" icon={passkeyIcon()} full busy={busy} onClick={add}>{t("passkey", { name: passkeyName() })}</Button>
        <Button full disabled={busy} onClick={onDone}>{t("skip")}</Button>
      </div>
    </Frame>
  );
}

function StepNumber({ step }: { step: number }) {
  return <span class="auth-step">{t("step", { step })}</span>;
}

function IncomeStep({ onDone }: { onDone: () => void }) {
  const [income, setIncome] = useState(me.value?.income ?? null);
  const { busy, error, save } = useSave();
  const form = useFirstField();
  const submit = (event: Event) => {
    event.preventDefault();
    void save(async () => {
      await mutate(() => api.put<Me>("/api/me", { income }));
      onDone();
    });
  };
  return (
    <Frame title={t("incomeTitle")} text={t("incomeText")} corner={<StepNumber step={1} />}>
      <form class="auth-actions" ref={form} onSubmit={submit}>
        <Field label={t("income")} hint={t("incomeHint")} error={error}>
          <MoneyInput value={income} onInput={setIncome} />
        </Field>
        <Button variant="cta" type="submit" full busy={busy} disabled={income === null}>{t("next")}</Button>
        <Button full disabled={busy} onClick={onDone}>{t("skip")}</Button>
      </form>
    </Frame>
  );
}

type Pick = "rent" | "electricity" | "phone" | "netflix" | "insurance" | "other";
const picks: Record<Pick, Category> = {
  rent: "home",
  electricity: "electricity",
  phone: "phone",
  netflix: "subscriptions",
  insurance: "insurance",
  other: "other",
};
const pickName = (pick: Pick) => (pick === "netflix" ? "Netflix" : t(pick));

interface CostStepProps {
  leaving: boolean;
  onSkip: () => void;
  onAdded: (cost: Recurring) => void;
}

function CostStep({ leaving, onSkip, onAdded }: CostStepProps) {
  const [pick, setPick] = useState<Pick | null>(null);
  const [id] = useState(newId);
  const [ownName, setOwnName] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const { busy, error, save } = useSave();
  const name = pick === "other" ? ownName.trim() : pick && pickName(pick);
  // The catalogue is large, so it is fetched only for a name of one's own. Until it is here, a cost is saved without it.
  const companies = useRef<typeof import("../add/companies")>(null);
  useEffect(() => {
    if (pick === "other") import("../add/companies").then((loaded) => { companies.current = loaded; }, () => {});
  }, [pick]);

  const submit = (event: Event) => {
    event.preventDefault();
    if (!pick || !name || !amount) return;
    const input: RecurringInput = {
      name, amount, category: picks[pick], service: pick === "netflix" ? "netflix" : null, every: 1, start: dayString(),
      ...(pick === "other" && companies.current?.costNamed(name)),
    };
    void save(async () => onAdded(await mutate(() => api.post<Recurring>("/api/recurring", { ...input, id }))));
  };

  return (
    <Frame title={t("costTitle")} text={t("costText")} corner={<StepNumber step={2} />}>
      <form class="welcome-form" onSubmit={submit}>
        <Choice label={t("what")} value={pick} onChange={setPick}
          options={(Object.keys(picks) as Pick[]).map((value) => ({
            value, label: pickName(value), icon: picks[value], service: value === "netflix" ? value : undefined,
          }))} />
        {pick === "other" && (
          <Field label={t("costName")}>
            <TextInput value={ownName} onInput={setOwnName} maxLength={80} autocomplete="off" />
          </Field>
        )}
        <Field label={t("amount")} error={error}>
          <MoneyInput value={amount} onInput={setAmount} />
        </Field>
        <div class="auth-actions">
          <Button variant="cta" type="submit" full busy={busy} disabled={!name || !amount || leaving}>{t("add")}</Button>
          <Button full busy={leaving} disabled={busy} onClick={onSkip}>{t("skip")}</Button>
        </div>
      </form>
    </Frame>
  );
}

function DoneStep({ cost, leaving, onOpen }: { cost: Recurring; leaving: boolean; onOpen: () => void }) {
  const amount = cost.prices[0]!.amount;
  const year = money(amount * 12);
  return (
    <Frame title={t("doneTitle")} text={t("doneText", { name: cost.name, amount: money(amount) })} corner={<StepNumber step={3} />} low>
      <div class="welcome-sum">
        <p class="welcome-number" style={{ "--chars": Math.max(year.length, 7) }}>{year}</p>
        <p class="welcome-caption">{t("year")}</p>
      </div>
      <Button variant="cta" full busy={leaving} onClick={onOpen}>{t("open")}</Button>
    </Frame>
  );
}
