# Kolla: build contract

Kolla (Swedish for "take a look") is a multi-tenant expense tracker. An 8-year-old must be able to use it.
Shared types: `web/src/lib/types.ts` (source of truth for JSON). Colours: `web/src/styles/tokens.css` only.

## Rules
- Clear, small code. No dead code, no speculative options, few dependencies. Repo is PUBLIC: no secrets, no personal email or names anywhere.
- Money is integer öre. Dates are strings. Swedish + English copy; plain short words, no jargon.

## Look and feel
Palette: sage #9FAA8D, warm beige #F4E6CF, burgundy #6A302D, paper #FAF6F1. **Burgundy is reserved for the CTA** and the current selection; nothing else
competes with it. Sage is for data and positive states (never as small text on paper: use --accent-ink). Beige for quiet blocks.
Type: Archivo Variable, using weight and width axes for confident, large numerals (tabular). Generous space, one clear action per screen.
No gradients, glow, emoji, uppercase tracked labels, or card-in-card. Touch targets >= 48px, inputs >= 16px font, visible focus, WCAG AA, prefers-reduced-motion,
safe-area insets, no horizontal overflow at 320px. Motion is subtle (transform/opacity only).
Phone (<900px): bottom nav bar. Computer: left sidebar. Nav is icons only, with aria-label and title. Nav: Home, Costs, Add (centre, burgundy), Statistics, Profile; owner also sees People.

## Frontend: Preact + signals + Vite, `web/src`
- `ui/index.ts` exports:
  `Button({variant?: "cta"|"quiet"|"danger", busy?, icon?, type?, onClick?, disabled?, full?, children})`,
  `SendButton({onSend: () => Promise<void>, label, sentLabel, disabled?})` (paper plane flies out on success, then check; on failure returns to idle and rethrows to toast),
  `Sheet({open, onClose, title, children})` (native dialog; bottom sheet on phone, centred on computer),
  `Field({label, hint?, error?, children})`, `TextInput({value, onInput: (v: string)=>void, ...native})`,
  `MoneyInput({value: number|null, onInput: (ore: number|null)=>void, autofocus?, id?})`, `Choice<T>({options: {value:T,label:string,icon?:Category,service?:string}[], value, onChange, label, error?})`,
  `Icon({name: IconName, size?})` (hand-tuned inline SVG set incl. one per Category), `Empty({icon,title,text,action?})`, `Skeleton`, `toast(message, {undo?: () => void})`, `Toasts`,
  `ConfirmSheet({open,onClose,onConfirm,title,text,confirmLabel})`, `ServiceLogo({service: string|null, name, category, size?})`.
- `lib/api.ts`: `api.get/post/put/del<T>(path, body?)`; sends `x-amz-content-sha256` (hex SHA-256 of the exact body, also for empty body) on non-GET; throws `ApiFail{code,status}`.
- `lib/store.ts`: signals `state: Signal<State|null>`, `me` (computed), `loadState()`, `mutate(fn)` (runs the call, then refreshes state), `signedIn()` (after every sign-in: forgets the person before, then loads), `logout(everywhere?)`. Last state is cached in IndexedDB for instant start, wiped on logout or 401.
- `lib/i18n.ts`: `lang` signal, `t(key, vars?)`; `defineCopy({sv:{...}, en:{...}})` returns a typed local `t`, so every page keeps its copy in its own file.
- `lib/format.ts`: `money(ore, {decimals?})`, `month(ym, "short"|"long")`, `percent(bp)`, `categoryName(c)`.
- `lib/router.ts`: `path` signal, `go(path)`, `<Link>`; routes `/`, `/costs`, `/stats`, `/profile`, `/people`, `/login`, `/invite#<token>`. Pages lazy load, prefetched on idle.
- `lib/install.ts`: `installState` signal: `{installed: boolean, canPrompt: boolean, platform: "ios"|"android"|"mac"|"windows"|"other"}`, `promptInstall()`. Desktop shell sets `window.__DESKTOP__ = true`, which means installed.
- `lib/passkey.ts`: `createPasskey()`, `signInWithPasskey()`.
- `data/services.ts`: `Service{id,name,aliases,category,rank}`, `findServices(q, kinds?)` (async, in a worker: for what a person types), `searchServices(q, kinds?): Service[]` (sync, only quick for an empty search), `serviceById(id)`; see the amendments on logos and search below.
- Pages default-export a component: `pages/Home.tsx, Costs.tsx, Stats.tsx, Profile.tsx, People.tsx, Login.tsx, Invite.tsx`. `pages/AddSheet.tsx` exports `addOpen: Signal<null | {kind?: "subscription"|"bill"|"loan"|"purchase", edit?: Recurring|Loan|Purchase}>` and `AddSheet` (mounted once in the shell).
- Strict CSP: no inline script or inline `<style>`; styles set through the DOM by Preact are fine. Each page has its own `.css` next to it; class names prefixed by page.

## Backend: Python 3.13, arm64 Lambda, `backend/app`
One function behind CloudFront `/api/*` (Lambda Function URL, AWS_IAM + OAC). Entry `app.main.handler`. Payload format 2.0. boto3 from runtime; only extra dependency `webauthn` (lazy import).
- `http.py` router, JSON, errors, cookies; `store.py` `Store` protocol + `DynamoStore` + `MemoryStore`; `auth.py`, `people.py`, `mail.py`, `mail_templates/`, `expenses.py`, `loans.py` (pure), `overview.py` (pure), `config.py`, `dev.py` (local server on :8000, MemoryStore, mail printed to console).
- `store.py`: `get(pk, sk)`, `put(item, *, if_absent=False)`, `delete(pk, sk)`, `query(pk, prefix="")`, `query_users()` (GSI1), `update(pk, sk, changes, *, expect=None)`, `take(pk, sk)` (atomic delete returning the item, for one-time tokens),
  `increment(pk, sk, field, *, below)` (atomic counter), `move(old, new)` (delete and write in one step), `delete_all(pk, *, keep=None)`.
- JSON answers of 1 KB or more are gzipped when the browser accepts it.
- Router: `@route("POST", "/api/loans", auth="user"|"owner"|None)` on `def f(req) -> dict | Response`; `req.user` (dict: id,email,name,role,lang...), `req.json`, `req.params`, `req.query`, `req.host`, `req.ip`; `raise ApiError(status, code)`.
- Table env `TABLE`; keys `pk`,`sk`,`gsi1pk`,`gsi1sk`, TTL `ttl`. Items: `U#<id>`/`PROFILE|REC#<id>|LOAN#<id>|BUY#<yyyy-mm-dd>#<id>|BUDGETS|KEY#<credid>|NET#<hash>` (networks the person has signed in from, hashed, 90 days); `EMAIL#<email>`/`USER`; `CRED#<credid>`/`USER`; `S#<sha256>`/`SESSION`; `INVITE#<sha256>`/`INVITE`; `CODE#<email>`/`<hash of the browser cookie>`; `CHAL#<id>`/`CHAL`; `RATE#<hash of the key>`/`RATE`.
- Env: `TABLE`, `OWNER_EMAIL_PARAM`, `GMAIL_USER_PARAM`, `GMAIL_PASSWORD_PARAM` (SSM SecureString names). Public host is header `x-app-host`, set by a CloudFront Function, never trusted from elsewhere.
- **Tenant isolation**: every financial key is built from `req.user["id"]` only. No endpoint accepts a user id for financial data. Owner endpoints return `Person` only and `people.py` never reads financial items (deleting a person uses `delete_all`).

### Endpoints (JSON)
Auth: `POST /api/auth/code {email, lang?}` -> 204 always (sends 6-digit code, 10 min, rate limited, no account enumeration; sets the cookie `__Host-code`, 10 min, and the code works only in the browser that asked for it); `POST /api/auth/verify {email, code, lang?}` -> Me, sets cookie;
`POST /api/auth/passkey/options {}` / `/verify` (discoverable login); `POST /api/passkey/options {}` / `/verify` (add, signed in); `POST /api/auth/logout`; `POST /api/auth/logout-all` (ends every session, deletes every passkey). Adding a passkey sends a short mail.
Cookie `__Host-session`, HttpOnly, Secure, SameSite=Strict, 90 days sliding. The configured owner email decides who the owner is at each sign-in with a code; whoever was the owner before becomes a user. Unknown emails get no account.
Invite: `POST /api/invite/peek {token}` -> {name, email, lang}; `POST /api/invite/accept {token, name}` -> Me + cookie (single use, 7 days).
Me: `PUT /api/me {name?, lang?, income?, onboarded?}` -> Me; `DELETE /api/me` (not owner).
Data: `GET /api/state?year=`; `POST /api/recurring`, `PUT /api/recurring/:id {name?,category?,service?,start?,every?, amount?, from?}` (amount and/or every, from a month, appends/replaces a price; every without from counts from this month;
start moves the first price along and must come before the second price, the first pause and the end, else `bad_start`), `POST /api/recurring/:id/stop {month}` (not before the start) / `/resume`, `DELETE`;
`POST/PUT/DELETE /api/loans[/:id]`, `POST /api/loans/preview LoanInput` -> LoanSummary, `GET /api/loans/:id/schedule` -> {rows: LoanRow[]}; `POST/PUT/DELETE /api/purchases[/:id]` ; `PUT /api/budgets {[category]: amount | null}` -> Budgets (changes only what is sent, null removes).
The three `POST`s that add something take `id`, 16 hex characters made once per form: posting the same id again saves over the item, so a retry never makes a second one.
`Recurring.prices[]` holds amount and interval from a month on, and a new interval counts its payments from that month; the top-level `every` is the one in force now. `pauses` are the unpaid months between a stop and a resume.
Limits per person: 300 recurring costs, 50 loans, 3,000 purchases a year, 200 price changes or pauses per cost (409 `too_many_items`); 300 new items an hour, 120 state calls a minute (429).
Owner: `GET /api/people` -> {people: Person[]}; `POST /api/people {email, name, lang}` (creates and emails the invite), `PUT /api/people/:id {name?, email?, status?}` (email only while invited, else 409 `already_joined`), `POST /api/people/:id/invite` (resend), `DELETE /api/people/:id`. Disabling or deleting kills sessions at once.
Loan payments count as category `loans` in the overview, and `fixed` includes them. `extra` is the part of `fixed` that is extra repayments; Statistics shows it apart and leaves it out of the normal month.
A loan's balance counts a payment from the day after its pay day. Statistics shows whole kronor, so parts can differ from their total by 1 kr. A 0-payment loan that never amortises (payment <= interest) is error `payment_too_low`.

## Infra: Terraform, eu-north-1, project prefix `kolla`
`infra/bootstrap` (state bucket, GitHub OIDC provider, deploy role; applied once by hand) and `infra/app` (everything else; applied by CI). S3 native state locking.
CloudFront (HTTP/3, brotli, OAC to private S3, security headers, CSP), Lambda arm64 with SnapStart on an alias, DynamoDB on-demand with PITR, SSM parameters (values set by hand, ignored by Terraform), log retention, alarms.
Assets under `/assets/*` immutable; `index.html`, `sw.js`, manifest no-cache; `/downloads/Kolla.dmg`, `/downloads/Kolla-Setup.exe`.

## Desktop: Tauri 2 in `desktop/`, opens the CloudFront URL in a window, built on GitHub macOS (universal) and Windows runners.

## Amendment (binding, overrides anything above): open sign-up
The app is free and anyone may join; invites stay as the owner's way to bring people in.
- `POST /api/auth/verify`: a correct code for an unknown email creates an active `user` (name empty, onboarded false) atomically. An invited email that signs in with a code is activated the same way, and its invite is consumed. Disabled people still get no session.
- `POST /api/auth/code` sends a code to any valid address, answers the same for all, with limits per email and network, per network (30 a day) and per day: 120 mails for new addresses, 240 for existing accounts
  (at most 180 of them to people asking from a network new to them) and 40 notes about new passkeys (Gmail allows about 500; the rest is for the owner's sign-in and invites).
- Login page: one flow for both ("Sign in or create a free account"). A person who is not onboarded gets the same welcome steps as an invited one, starting with their name.
- People page also lists people who joined by themselves; the owner still never sees expenses.

## Amendment (binding): existing OIDC provider
The target account already has the GitHub OIDC provider and other projects may use it. `infra/bootstrap` must look it up with a data source by default and never create, change or destroy it
(creating one is opt-in by variable). Never write the AWS account id in the repository.

## Amendment (binding): every company has its real logo
- Everything a user can find by search shows the company's real logo, in full colour. No monograms, no look-alikes. A catalogue entry without a logo fails the tests.
- The catalogue covers subscriptions, bills, shops (IKEA, ICA, Coop, Willys...) and lenders. `Purchase` and `LoanInput` therefore also have `service: string | null` (validated in the backend like on `Recurring`),
  and the add sheet searches the catalogue for all four kinds. If a typed name equals a catalogue name or alias, its service is filled in automatically.
- Only something the user names themselves and that no company matches (such as "Pocket money") shows its category icon.
- Logos are 144px WebP files at `web/public/logos/<service id>.webp`, shown by URL and loaded only when visible; the browser never calls other sites for them.

## Amendment (binding): nobody searches in vain
The audience is Gen Z in Sweden, and the app is open to everyone. Search works by name, by alias and by meaning.
- **Catalogue**: `web/src/data/catalogue/<area>.ts`, each default-exporting `Entry[]` = `[id, name, category, domain, words]`; `words` is a comma-separated string of aliases, Swedish and English search words, common misspellings
  ("burger,hamburgare,snabbmat,fast food"). Ids are `[a-z0-9-]{1,40}`, permanent once released.
- **Search order**: exact name, start of a name word, start of an alias, start of a meaning word, inside a name, then one-typo matches; popular first within each. "burgers" shows McDonald's, Max, Burger King, then Foodora, Uber Eats, Bolt Food.
- **Live lookup**: when the catalogue gives few or no results, `GET /api/brands?q=` (signed in, rate limited) asks the iTunes Search API (country se, then us) and returns `{brands: {id: "app:<number>", name, category}[]}`;
  only the search text leaves our servers, never anything about the user. Results are cached in DynamoDB (`BRANDQ#<q>`/`BRANDQ`, `BRAND#<number>`/`BRAND`).
- **Live logo**: `GET /brand/<number>` returns the official app icon as an image. The backend looks the number up itself, fetches only from `https://*.mzstatic.com`, limits size and type; CloudFront caches it for a year. No sign-in, no cookies, no query strings.
- `service` anywhere is null, a catalogue id, or `app:<number>`; the backend validates it with `^([a-z0-9-]{1,40}|app:[0-9]{1,12})$`.
- `ServiceLogo` needs no catalogue: id -> `/logos/<id>.webp`, `app:<n>` -> `/brand/<n>`, null or failed image -> category icon.
- **Infra**: CloudFront behaviour `/brand/*` to the Lambda origin (GET only, cached, no cookies or query, x-app-host function) and `/logos/*` from S3 (not hashed: cache 30 days; `deploy.yml` sets the header). Backend routes only `/api/*` and `/brand/*`.
