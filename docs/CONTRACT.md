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
Phone (<900px): bottom nav bar. Computer: left sidebar. Nav is icons only, with aria-label and title. Nav: Home, Costs, Add (centre, burgundy), Statistics, Profile; owner also sees People. The owner's statistics about the app are a tab inside Statistics, not a seventh icon.

## Frontend: Preact + signals + Vite, `web/src`
- `ui/index.ts` exports:
  `Button({variant?: "cta"|"quiet"|"danger", busy?, icon?, type?, onClick?, disabled?, full?, children})`,
  `SendButton({onSend: () => Promise<void>, label, sentLabel, disabled?})` (paper plane flies out on success, then check; on failure returns to idle and rethrows to toast),
  `Sheet({open, onClose, title, children})` (native dialog; bottom sheet on phone, centred on computer; Back closes it like Escape, with the question when something is typed; the focus goes back to what opened the first of several sheets),
  `Field({label, hint?, error?, children})`, `TextInput({value, onInput: (v: string)=>void, ...native})`,
  `MoneyInput({value: number|null, onInput: (ore: number|null)=>void, autofocus?, id?})`, `Choice<T>({options: {value:T,label:string,icon?:Category,service?:string}[], value, onChange, label, error?})`,
  `Icon({name: IconName, size?})` (hand-tuned inline SVG set incl. one per Category), `Empty({icon,title,text,action?})`, `Skeleton`, `toast(message, {undo?: () => void})`, `Toasts`,
  `MonthSelect({label, value, onChange, min, years})`, `HitCount({count: number|null})` (tells screen readers how much a search found),
  `ConfirmSheet({open,onClose,onConfirm,title,text,confirmLabel})`, `ServiceLogo({service: string|null, name, category, size?})`.
- `lib/api.ts`: `api.get/post/put/del<T>(path, body?)`, and `api.signIn(path, body)` for a post that signs someone in: it waits for the calls already under way, whose late answers could carry the cookies of whoever was here before. Sends `x-amz-content-sha256` (hex SHA-256 of the exact body, also for empty body) on non-GET; throws `ApiFail{code,status}`.
- `lib/store.ts`: signals `state: Signal<State|null>`, `me` (computed), `loadState()`, `stale` (the newest load failed: the shell then says that what is shown was saved last, and tries again every 15 seconds), `mutate(fn)` (runs the call, then refreshes state, also when it fails with 404 or 409: something changed on another device), `signedIn()` (after every sign-in: calls `newSignIn()` in `api.ts`, forgets the person before, then loads, and tells the other tabs to do the same), `logout(everywhere?)`. Last state is cached in IndexedDB for instant start, wiped on logout or 401. A 401 from a request that started before the latest sign-in signs nobody out. Tabs tell each other who is signed in; one that is still loading when it hears "nobody" asks the server itself.
- `lib/i18n.ts`: `lang` signal, `t(key, vars?)`; `defineCopy({sv:{...}, en:{...}})` returns a typed local `t`, so every page keeps its copy in its own file.
- `lib/format.ts`: `money(ore, {decimals?})`, `month(ym, "short"|"long")`, `percent(bp)`, `categoryName(c)`.
- `lib/router.tsx`: `path` signal, `go(path)` (the page they are on already only scrolls to the top), `<Link>`, `sheetOpened(back)` (used by `Sheet` alone: one extra history entry, so that Back closes the sheet and not the page); routes `/`, `/costs`, `/stats`, `/stats/app` (owner), `/profile`, `/people` (owner), `/login`, `/invite#<token>`, `/privacy` (everyone, also signed out). Pages lazy load, prefetched on idle.
- `lib/install.ts`: `installState` signal: `{installed: boolean, canPrompt: boolean, platform: "ios"|"android"|"mac"|"windows"|"linux"|"other"}`, `promptInstall()`. The platform comes from `platformOf()` in `lib/platform.ts`. Desktop shell sets `window.__DESKTOP__ = true`, which means installed.
- `lib/passkey.ts`: `createPasskey()`, `signInWithPasskey()`.
- `data/services.ts`: `Service{id,name,aliases,category,rank}`, `findServices(q, kinds?)` (async, in a worker: for what a person types), `searchServices(q, kinds?): Service[]` (sync, only quick for an empty search), `serviceById(id)`; see the amendments on logos and search below.
- `lib/sound.ts`: click sounds. `startSounds()` listens to the whole page once, so controls need no sound code. A failure message uses `toastFail`; other failures call `failed()`, unless they show as `role=alert` or `aria-invalid`, which are heard by themselves. The mute switch is in Profile and is kept on the device.
- `styles/pointer.css` is the only file that may set `cursor`: the mouse pointer is always the normal arrow.
- Pages default-export a component: `pages/Home.tsx, Costs.tsx, Stats.tsx, Profile.tsx, People.tsx, Login.tsx, Invite.tsx, OwnerStats.tsx, Privacy.tsx`. `pages/AddSheet.tsx` exports `addOpen: Signal<null | {kind?: "subscription"|"bill"|"loan"|"purchase", edit?: Recurring|Loan|Purchase}>` and `AddSheet` (mounted once in the shell).
- Strict CSP: no inline script or inline `<style>`; styles set through the DOM by Preact are fine. Each page has its own `.css` next to it; class names prefixed by page.

## Backend: Python 3.13, arm64 Lambda, `backend/app`
One function behind CloudFront `/api/*` (Lambda Function URL, AWS_IAM + OAC). Entry `app.main.handler`. Payload format 2.0. boto3 from runtime; only extra dependency `webauthn` (lazy import).
- `http.py` router, JSON, errors, cookies; `store.py` `Store` protocol + `DynamoStore` + `MemoryStore`; `auth.py`, `people.py`, `mail.py`, `mail_templates/`, `expenses.py`, `loans.py` (pure), `overview.py` (pure), `counts.py` (counting, never raises), `stats.py` (owner statistics), `waiting.py` (payments the phone sends), `config.py`, `dev.py` (local server on :8000, MemoryStore, mail printed to console). `backend/restore.py` is not in the Lambda: an admin runs it to copy lost costs back from a restored table.
- `store.py`: `get(pk, sk)`, `put(item, *, if_absent=False)`, `delete(pk, sk)`, `query(pk, prefix="")`, `query_users()` (GSI1, only the fields the owner's pages need, never `income`), `update(pk, sk, changes, *, expect=None)`, `take(pk, sk)` (atomic delete returning the item, for one-time tokens),
  `increment(pk, sk, field, *, below)` (atomic counter), `move(old, new)` (delete and write in one step), `delete_all(pk, *, keep=None)`, `get_many(keys)` and `add(pk, sk, field)` (see the amendment on statistics and sign-in).
- JSON answers of 1 KB or more are gzipped when the browser accepts it.
- Router: `@route("POST", "/api/loans", auth="user"|"owner"|"key"|None)` on `def f(req) -> dict | Response`; `req.user` (dict: id,email,name,role,lang...), `req.json`, `req.params`, `req.query`, `req.host`, `req.ip`; `raise ApiError(status, code)`.
- Table env `TABLE`; keys `pk`,`sk`,`gsi1pk`,`gsi1sk`, TTL `ttl`. Items: `U#<id>`/`PROFILE|REC#<id>|LOAN#<id>|BUY#<yyyy-mm-dd>#<id>|BUDGETS|KEY#<credid>|NET#<hash>|S#<session id>|SEEN#<yyyy-mm>|STARTED|BRANDQ#<hash of the search>|WAITKEY|WAIT#<id>|BANK#<id>|BANKSTATE#<hash>|BANKTX#<id>|BANKCLOSE#<session>` (`NET#`: networks the person has signed in from, hashed, 90 days; `BRANDQ#`: see live lookup below; `S#`, `SEEN#` and `STARTED`: see the amendment on statistics and sign-in; `WAITKEY`, `WAIT#`: see the amendment on payments from the phone); `EMAIL#<email>`/`USER`; `CRED#<credid>`/`USER`; `STATS`/`START|MONTH#<yyyy-mm>|SHOWN#<yyyy-mm>`; `INVITE#<sha256>`/`INVITE`; `CODE#<email>`/`<hash of the browser cookie>`; `CHAL#<id>`/`CHAL`; `RATE#<hash of the key>`/`RATE`.
- Env: `TABLE`, `OWNER_EMAIL_PARAM`, `GMAIL_USER_PARAM`, `GMAIL_PASSWORD_PARAM` (SSM SecureString names). Public host is header `x-app-host`, set by a CloudFront Function, never trusted from elsewhere.
- **Tenant isolation**: every financial key is built from `req.user["id"]` only. No endpoint accepts a user id for financial data. Owner endpoints return `Person` only and `people.py` never reads financial items (deleting a person uses `delete_all`).

### Endpoints (JSON)
Auth: `POST /api/auth/code {email, lang?}` -> 204 always (sends 6-digit code, 10 min, rate limited, no account enumeration; sets the cookie `__Host-code`, 10 min, and the code works only in the browser that asked for it); `POST /api/auth/verify {email, code, lang?}` -> Me, sets cookie;
`POST /api/auth/passkey/options {}` / `/verify` (discoverable login); `POST /api/passkey/options {}` / `/verify` (add, signed in); `POST /api/auth/logout`; `POST /api/auth/logout-all` (ends every session, deletes every passkey). Adding a passkey sends a short mail.
Cookies `__Host-access` (15 minutes) and `__Host-refresh` (30 days, again at every rotation), both HttpOnly, Secure, SameSite=Strict; see the amendment on statistics and sign-in. Wherever an endpoint "sets cookie", it sets both. The configured owner email decides who the owner is at each sign-in with a code; whoever was the owner before becomes a user. Unknown emails get no account.
Invite: `POST /api/invite/peek {token}` -> {name, email, lang}; `POST /api/invite/accept {token, name}` -> Me + cookie (single use, 7 days).
Me: `PUT /api/me {name?, lang?, income?, onboarded?, counted?}` -> Me; `DELETE /api/me` (not owner).
Data: `GET /api/state?year=`; `POST /api/recurring`, `PUT /api/recurring/:id {name?,category?,service?,start?,every?, amount?, from?}` (amount and/or every, from a month, appends/replaces a price; every without from counts from this month;
start moves the first price along and must come before the second price, the first pause and the end, else `bad_start`), `POST /api/recurring/:id/stop {month, undo?}` (not before the start; `undo: true` takes back a `/resume`) / `/resume`, `DELETE`;
`POST/PUT/DELETE /api/loans[/:id]` (`PUT` changes only the fields that are sent, 409 `conflict` when another device saves at the same moment), `POST /api/loans/preview LoanInput` -> LoanSummary, `GET /api/loans/:id/schedule` -> {rows: LoanRow[]}; `POST/PUT/DELETE /api/purchases[/:id]` ; `PUT /api/budgets {[category]: amount | null}` -> Budgets (changes only what is sent, null removes).
The three `POST`s that add something take `id`, 16 hex characters made once per form: posting the same id again saves over the item, so a retry never makes a second one.
The forms take dates from 1950 to 2100, like the backend, and mark the date field itself when the year is outside that. When something bought is added, "Buy again" shows at most 6 things from the last 90 days of the year in `State`, most frequent first; a tap fills in the form and never saves.
`Recurring.prices[]` holds amount and interval from a month on, and a new interval counts its payments from that month; the top-level `every` is the one in force now. `pauses` are the unpaid months between a stop and a resume. If a payment would have fallen inside a pause, the payments count from the month after it; otherwise the old rhythm stays.
Stop ends a cost after this month in one tap. A cost with an end shows "Last month you pay" in its sheet, where any month from the start on can be saved (the same `/stop`). Pauses after that month are kept, so a wrong month can be put right; only `undo: true` puts back the pauses as they were before the resume. The server keeps those on the item as `before_resume`, which is never in any answer. An ended cost shows the price of its last month, and prices that begin after the last month are left out.
A purchase in Costs is deleted without a question. Its undo posts it again with the same id, and is offered again when it fails.
Home's "Coming up" is the next payment of each fixed cost from today and 30 days on; "Still to pay" counts only those of this month. `LoanSummary.next_month` is there for that, and can be missing in a copy saved on the device.
While this year has fewer than 5 purchases, Home and Costs also fetch last year's, so that the list, the search and "Show all" agree. When that call fails and nothing is saved this year, Home says so with "Try again" and not the first-time text. Statistics without any costs this year offers last year when it has some, and shows the first-time text only when it has none.
The search in Costs matches names and categories, and of the companies only the 50 best hits, so that "mat" does not show clothes.
Limits per person: 300 recurring costs, 50 loans, 3,000 purchases a year, 200 price changes or pauses per cost (409 `too_many_items`); 300 new items an hour, 120 state calls a minute (429).
Owner: `GET /api/people` -> {people: Person[]}; `POST /api/people {email, name, lang}` (creates and emails the invite), `PUT /api/people/:id {name?, email?, status?}` (email only while invited, else 409 `already_joined`), `POST /api/people/:id/invite` (resend), `DELETE /api/people/:id`. Disabling or deleting kills sessions at once.
`Person.created` is a date without a time. `GET /api/owner/stats` -> OwnerStats. For everyone: `POST /api/downloads {system}` -> 204.
Loan payments count as category `loans` in the overview, and `fixed` includes them. `extra` is the part of `fixed` that is extra repayments; Statistics shows it apart and leaves it out of the normal month.
A loan's balance counts a payment from the day after its pay day. Statistics shows whole kronor, so parts can differ from their total by 1 kr. A 0-payment loan that never amortises (payment <= interest) is error `payment_too_low`.
A category chosen in Statistics lists the costs behind its amount (not for loans, whose months are not in the state). "Save {year} as a file" makes a CSV in the browser, one row per payment through the end of this month, which adds up to the year's total. The iPhone home screen app shares it; the computer app hides the button, because downloads are not proven there.

## Infra: Terraform, eu-north-1, project prefix `kolla`
`infra/bootstrap` (state bucket, GitHub OIDC provider, deploy role; applied once by hand) and `infra/app` (everything else; applied by CI). S3 native state locking.
CloudFront (HTTP/3, brotli, OAC to private S3, security headers, CSP), Lambda arm64 with SnapStart on an alias, DynamoDB on-demand with PITR, SSM parameters (values set by hand, ignored by Terraform), log retention, alarms.
Assets under `/assets/*` immutable; `index.html`, `sw.js`, manifest no-cache; the companies are in `assets/catalogue-<hash>.js`, which imports nothing, so a release that changes no company keeps it; `/downloads/Kolla.dmg`, `/downloads/Kolla-Setup.exe`, `/downloads/Kolla.deb`.

## Desktop: Tauri 2 in `desktop/`, opens the CloudFront URL in a window, built on GitHub macOS (universal), Windows and Ubuntu 24.04 (x86_64) runners.

## Amendment (binding, overrides anything above): open sign-up
The app is free and anyone may join; invites stay as the owner's way to bring people in.
- `POST /api/auth/verify`: a correct code for an unknown email creates an active `user` (name empty, onboarded false) atomically. An invited email that signs in with a code is activated the same way, and its invite is consumed. Disabled people still get no session, with one exception: a correct code for the configured owner address turns its account on again, unless its deletion was cut short. Nobody else could turn a new owner on.
- `POST /api/auth/code` sends a code to any valid address, answers the same for all (502 `mail_failed` for everyone while the Gmail settings are missing, and for 5 minutes after Google refused the login: `RATE#mail-login`/`RATE`; the request that finds out still gets 204), with limits per email and network, per network (30 a day) and per day: 120 mails for new addresses, 240 for existing accounts
  (at most 180 of them to people asking from a network new to them) and 40 notes about new passkeys (Gmail allows about 500; the rest is for the owner's sign-in and invites).
- Anyone can reach the person who runs Kolla: `pages/contact/Contact.tsx` shows the address on Login, Profile and Privacy.
- Login page: "Log in" and "Create account" are two choices on the same page. Creating asks for a name and an email. A code signs in or creates the account, whichever is right, so the wrong choice still works and nobody learns whether an address has an account. The typed name is saved only for an account without one.
- Once a code is sent, the device remembers the address, the typed name, the choice and the time (never the code) in localStorage for 10 minutes, so a reload or a closed home-screen app comes back to the code step. It is removed after sign-in and on "Change email".
- A passkey the server does not have (after "Sign out everywhere" or a deleted account) answers 400 `passkey_unknown`, and the device is asked to forget it. Every other failure stays `passkey_failed`.
- `/invite` says that a link no longer works only when the server refused one. Anyone else who is signed out there goes to `/login`.
- Face ID, Touch ID, Windows Hello or the screen lock is the first button wherever the device has it. After every sign-in with a code on such a device, Kolla offers to turn it on, and it can be skipped. The code by email stays: it is needed to create an account, on a new device and after a lost phone.
- A person who is not onboarded gets the same welcome steps as an invited one, starting with their name if it is missing. If the last step cannot be saved, the app lets them in anyway and saves it after the next load; only after a restart can the welcome show once more.
- People page also lists people who joined by themselves; the owner still never sees expenses. From 11 people it has a search on name and email.

## Amendment (binding): existing OIDC provider
The target account already has the GitHub OIDC provider and other projects may use it. `infra/bootstrap` must look it up with a data source by default and never create, change or destroy it
(creating one is opt-in by variable). Never write the AWS account id in the repository.

## Amendment (binding): every company has its real logo
- Everything a user can find by search shows the company's real logo, in full colour. No monograms, no look-alikes. A catalogue entry without a logo fails the tests.
- The catalogue covers subscriptions, bills, shops (IKEA, ICA, Coop, Willys...) and lenders. `Purchase` and `LoanInput` therefore also have `service: string | null` (validated in the backend like on `Recurring`),
  and the add sheet searches the catalogue for all four kinds. If a typed name equals a catalogue name or alias, its service is filled in automatically, also under "Other" in the welcome.
- Only something the user names themselves and that no company matches (such as "Pocket money") shows its category icon.
- Logos are 144px WebP files at `web/public/logos/<service id>.webp`, shown by URL and loaded only when visible; the browser never calls other sites for them.

## Amendment (binding): nobody searches in vain
The audience is Gen Z in Sweden, and the app is open to everyone. Search works by name, by alias and by meaning.
- **Catalogue**: `web/src/data/catalogue/<area>.ts`, each default-exporting `Entry[]` = `[id, name, category, domain, words]`; `words` is a comma-separated string of aliases, Swedish and English search words, common misspellings
  ("burger,hamburgare,snabbmat,fast food"). Ids are `[a-z0-9-]{1,40}`, permanent once released.
- **Search order**: exact name, start of a name word, start of an alias, start of a meaning word, inside a name, then one-typo matches; popular first within each. "burgers" shows McDonald's, Max, Burger King, then Foodora, Uber Eats, Bolt Food.
  In the subscription search, adding the typed name yourself comes last, but first when nothing in the catalogue has that name in its own and there are no hits or five or more; fewer are often a misspelled company.
- **Live lookup**: when the catalogue gives few or no results, `GET /api/brands?q=` (signed in, rate limited) asks the iTunes Search API (country se, then us) and returns `{brands: {id: "app:<number>", name, category}[]}`;
  only the search text leaves our servers, never who the user is. The name fields for costs ask too, so `/privacy` says that what is typed there can go to Apple. A search is remembered per person, never shared: a quick answer would tell others that somebody had searched for that company.
  It is saved as `U#<id>`/`BRANDQ#<hash of the search>` for 90 days (1 day when nothing was found) and goes away with the account. Icons are shared by everyone (`BRAND#<number>`/`BRAND`).
  So the same word from two people asks Apple twice, and all share 14 searches a minute; above that, or above 5 new ones a minute for one person,
  the app says it is still looking and asks again for the latest text a minute later. Adding the name yourself works all the time.
- **Live logo**: `GET /brand/<number>` returns the official app icon as an image. The backend looks the number up itself, fetches only from `https://*.mzstatic.com`, limits size and type; CloudFront caches it for a year. No sign-in, no cookies, no query strings.
- `service` anywhere is null, a catalogue id, or `app:<number>`; the backend validates it with `^([a-z0-9-]{1,40}|app:[0-9]{1,12})$`.
- `ServiceLogo` needs no catalogue: id -> `/logos/<id>.webp`, `app:<n>` -> `/brand/<n>`, null or failed image -> category icon.
- **Infra**: CloudFront behaviour `/brand/*` to the Lambda origin (GET only, cached, no cookies or query, x-app-host function) and `/logos/*` from S3 (not hashed: cache 30 days; `deploy.yml` sets the header). Backend routes only `/api/*` and `/brand/*`.

## Amendment (binding, overrides anything above): owner statistics, sign-in and Linux
**The promise:** in the app, the owner never sees anyone's costs, or when someone uses Kolla. Always write "in the app": whoever runs the AWS account or reads the sender mailbox could technically see more (known limits below).

### Sign-in: two cookies
Both are random and checked by the server. No JWT and no refresh endpoint: renewal happens inside the normal request.

| Cookie | Max-Age | Flags |
|---|---|---|
| `__Host-access` | 900 (15 minutes) | `Path=/; HttpOnly; Secure; SameSite=Strict` |
| `__Host-refresh` | 2592000 (30 days), again at every rotation | the same |

- In dev the names are `access` and `refresh`, without Secure. Never add `Expires`. The value is `<user id>.<session id>.<secret>`, with its own secret per cookie, and its shape is checked before any read.
- Item `U#<id>`/`S#<session id>`: `access`, `refresh`, `previous` (SHA-256 of the secrets; `previous` starts as null), `access_expires`, `rotated_at`, `created`, `ttl` = 30 days after sign-in or the last rotation. Past its `ttl` it is dead, even if DynamoDB has not removed it yet.
- The refresh cookie decides the user and the session; without a well-formed one, the access cookie does. An access cookie that names another user or session is ignored. Neither: 401 without a database read.
- The person and the session are read together. 401 when either is missing, the person is disabled, or the session is older than `sessions_from`.
- An access secret that matches and has not expired: go on, no cookies. Otherwise the refresh secret decides:

| It equals | Do |
|---|---|
| `previous`, rotated at most 60 s ago | Serve, send no cookies: a parallel request already carries them |
| `refresh`, or `previous` from longer ago (the answer was lost) | Rotate: new `access` and `refresh`, `previous` = the hash shown, `ttl` = now + 30 days. Always with `expect` on the `refresh` just read |
| nothing | Delete the session, log it without any id, 401 |

- An update that loses the race starts again from the read, at most 3 times in all, then 500, never 401. Rotation never changes `created`. A wrong `Origin` rotates nothing.
- Every answer carries renewed cookies, also 4xx and 5xx. Sign-out and account deletion set their own, which win. A 401 never clears cookies. `/brand/*` never gets a cookie.
- Signing in first ends the session the browser had.
- Old `__Host-session` cookies are ignored: everyone signs in once after the release.
- **Limits:** someone who copies both cookies can use them until sign-out everywhere, or until 30 days without use. A copied refresh token is noticed only when both sides use it. Never promise that theft is always detected.

### Data
| pk / sk | Fields | Life |
|---|---|---|
| `STATS` / `START` | `date`: when counting began | permanent |
| `STATS` / `MONTH#<yyyy-mm>` | `joined`, `returning`, `started`, `closed`, `mac`, `windows`, `linux`, `errors`, `mail`; missing = 0 | permanent, about nobody |
| `STATS` / `SHOWN#<yyyy-mm>` | `band`: `{low, high, of}` or null | permanent |
| `U#<id>` / `SEEN#<yyyy-mm>` | only `ttl` | 2 days after the month ends |
| `U#<id>` / `STARTED` | only `ttl` | 8 days |

- `PROFILE` gains `joined_on` (the date the account became active; missing on accounts from before the release, which count as joined earlier), `paused_month` (set on pause and on resume) and `counted` (missing = true). `joined_on` and `paused_month` are never in any answer.
- `get_many(keys)`: one strongly consistent `BatchGetItem`, answers in the same order, expired = None. It raises when DynamoDB does not answer for every key; that must never look like "missing", which would sign people out.
- `add(pk, sk, field)`: adds 1, creating the item and the field. A lost answer can rarely count twice.
- `counts.py` never raises. On failure it prints only the error type, and the missed count is accepted. A person counts once through a marker that expires; no last-active date is stored.

### Endpoints and types
| Endpoint | Auth | Answer |
|---|---|---|
| `GET /api/owner/stats` | `owner` | `OwnerStats`. 30 a minute, then 429 `too_many` |
| `POST /api/downloads {system: "mac"\|"windows"\|"linux"}` | `user` | 204. Another value: 400 `bad_system`. Counts a person once per system and 30 days, never the owner or someone who turned counting off |
| `PUT /api/me {counted?: boolean}` | `user` | `Me`, which gains `counted`. Not a bool: 400 `bad_counted` |

**Every `owner` endpoint**, also `/api/people`, requires the role and that the email is the configured owner's, else 403 `forbidden`: an earlier owner must not keep access.

`Band`, `Level`, `DesktopSystem`, `OwnerMonth` and `OwnerStats` are in `web/src/lib/types.ts`. The answer holds no id, email, name or amount. It is not saved on the device.

### What the owner sees
Days and months are Europe/Stockholm. The owner is never counted.

| KPI | Definition | Shown as |
|---|---|---|
| People | Active users now; next to it, invited and turned off | Exact |
| New | Accounts that became active in the month | Exact |
| Using Kolla | `joined + returning` of a finished month. Using = the app loaded the person's data at least once that month | Range |
| Came back | `returning` of the last finished month, of the people who joined before it | Range |
| Got started | Saved a first cost, loan or purchase on day 0 to 6 after joining | Range, per group of at least 20 joiners |
| Closed accounts | People who deleted their own account. Removals by the owner are not counted | Exact |
| Downloads | Different people per system who tapped Download, all finished months together | Rounded down to 10; below 10 null |
| Is it working | Unexpected server errors, and mails that failed or were stopped by the daily share, this month | 0 `none`, 1 to 19 `some`, 20 or more `many` |

- **Range rule** (`stats.band`): nothing below 20 people. From 20, `0..of` is split into fixed parts that never overlap and hold at least 5 values each, and only the part is shown, as `{low, high, of}`. So any four people could all be in the figure, or all be outside it. No random rounding.
- `of` for "came back": active users who joined before the month and were not paused or resumed in it or later. People who turned counting off stay in `of`, and the page says that some may have chosen not to be counted.
- **Frozen once:** the first time the owner opens the page after a month ended, its range is saved with `if_absent` and read back. Pausing, deleting or reopening never changes it.
- `returning` is `partial` for the month counting began in (unless it began on the 1st), also while it is the current month, because it never gets a range. Otherwise it is `later` for the current month, and `few` below 20 people.
- "Got started" groups are made of finished months, oldest first, each ready from the 8th of the month after. A group is complete at 20 joiners; groups never overlap, and the newest complete one is shown.
- "Closed accounts" shows this month, and under it only the earlier months in which someone closed their account.
- Never compare two ranges as "more" or "less". Never show 0 where a figure is hidden: show the reason.
- **`stats.py` may read only `query_users()` and `STATS`, and write only `STATS`.** Never `REC#`, `LOAN#`, `BUY#`, `BUDGETS`, `S#`, `SEEN#`, `STARTED` or `income`.
- `/privacy` says what is saved and sent. A change to either changes that page in the same release.

### Linux and other systems
- One file, `/downloads/Kolla.deb`, for Ubuntu 24.04 or later and Debian 13 or later, x86_64. No AppImage: other Linux systems use the browser's own install. The Mac and Linux apps have no passkeys; the email code works there.
- Phones: `pages/install/PhoneInstall.tsx` shows a card on Login, Home and Profile that opens numbered steps for the browser in use (`phoneBrowser()` in `lib/platform.ts`, steps in `pages/install/steps.ts`). Where the browser has its own install question, the button opens that instead. The card is gone inside the installed app, after the browser says it was installed, and after "I have added Kolla", because Safari cannot see the home screen. Profile then keeps a small link to the steps, only in the browser.
- The Safari steps were followed on iOS 27.2. Words on the phone's buttons must match the phone exactly, so check them on a device before changing them.
- `POST /api/auth/separate` -> 204, sets cookie: a new session beside the one that asks, which stays. iPhones can copy the cookies to the app on the home screen, and renewing one copy would end the other, so the app asks for its own at its first start. It needs the refresh cookie (409 `not_renewable` without), at most 10 a day.
- `platformOf({ua, touchPoints, finePointer})` in `lib/platform.ts` tells the systems apart: iPads that call themselves Mac are `ios`, large Android tablets that call themselves Linux are `android`, Linux on ARM and Chromebooks are `other`. Chrome says x86_64 on every Linux computer, so `install.ts` also asks it for the processor. The system stays on the device, except for the tap on Download.
- A download button shows only when its file exists. "Another device?" in Profile is always there. On a phone it has no files: it says to open Kolla on the computer.
- `desktop.yml` uploads `Kolla.deb` before the `.exe`. `deploy.yml` checks every file, and starts a new build when one is missing or has another address.

### Known limits
1. **The sender mailbox can open accounts.** Whoever reads it can probably find sign-in codes and invite links in Sent, and see who signed in when. Code cannot fix this; see [DEPLOY.md](DEPLOY.md#6-turn-on-email).
2. Whoever runs the AWS account can read the table, its logs and its backups.
3. **Fake accounts get around the 20.** An owner who makes about 19 accounts of their own can find out whether one other person used Kolla in a finished month, got started, or tapped Download. So the app never promises that nobody can be singled out.
4. "Came back" and "Got started" stay locked until at least 20 people qualify. People, new, closed and "is it working" work from the first day.
5. Everyone signs in again once at the release, and after that only on a device not used for a month.
6. The privacy page has a contact address, but does not name who runs Kolla, because the repository is public. The owner decides how to add that.
7. The Linux app has no passkeys.
8. **Ranges are approximate.** `returning` also counts people who later left or were turned off, `of` does not. Lowering the count when somebody is turned off would let the owner watch one person's effect on it.
9. The limits on sign-in codes can answer 429 for one address. That can hint that someone recently asked for a code for it, or has signed in from the same network. A silent 204 would leave people waiting for a mail that never comes.
10. `/brand/<number>` remembers icons for everyone. A stranger who tries app numbers can get a weak hint that an app has been looked up or found in somebody's search, never by whom. Unknown numbers are limited to 10 an hour per network.
11. Renewal has no lock between tabs. If one tab renews an old session at the same moment as someone else signs in in another tab, the old cookies can win. Signing in again fixes it.

## Amendment (binding): payments from the phone
A payment made on the phone comes to Kolla by itself and waits on Home until the person taps Add. Nothing is added without that tap: refunds, declined payments and doubles would end up in the totals.

A payment with the company and sum of a subscription or bill that is due the same month is in the totals already. The card says so, and its first button removes it.

| Endpoint | Auth | Answer |
|---|---|---|
| `POST /api/waiting?from=tap\|bank`, plain text: the title on the first line, the text below | `key` | 200 `{}`. 401 `no_key` or `bad_key`, 400 `bad_from`, 409 `too_many_items`, 429 `too_many` |
| `DELETE /api/waiting/:id` | `user` | 204, also when it is gone already |
| `PUT /api/waiting/:id` `{from, title, text, date, at}` | `user` | 204. Undo: puts a payment back as `State` gave it. 400 `bad_id`, `bad_from`, `bad_text` (also empty, or a one-time code), `bad_date` or `bad_at` (later than now, or 30 days old), 409 `too_many_items`, 429 `too_many` |
| `POST /api/waiting/key` | `user` | `{key}`, shown once. Replaces the old key |
| `DELETE /api/waiting/key` | `user` | 204 |

- `State` gains `waiting: {id, from, title, text, date, at}[]`, newest first (`at` in epoch seconds), and `phone: "off"|"new"|"on"`: no key that works, a key never used, a key that has been used.
- `POST /api/purchases` with the id of a waiting payment also removes it from the waiting ones. So adding is one call, and a retry or a second phone saves the same purchase again instead of a second one.
- Undo brings the card back. After Add the app puts the payment back first and then deletes the purchase, so a failure on the way loses nothing. "Not mine" deletes at once, and undo waits for that before it puts the payment back.
- A message and its Undo are gone when the sign-in ends, so that nobody undoes what the person before did.
- For 0.6 seconds after the card changed, its buttons do nothing: the second tap of a double tap would answer for a card nobody has read.
- The card compares with the purchases of this year and last year, for payments that came twice and for what the person chose for the same shop before.

### The key
- `kolla_<user id>.<43 characters>`, sent in `x-kolla-key`. Not in `Authorization`: CloudFront signs every call to the API and puts its own there. Bodies need their SHA-256 in `x-amz-content-sha256`, also from the phone.
- One per person, for all their shortcuts. Only the hash of the secret is saved, and `/api/state` never returns it.
- It opens `POST /api/waiting` and nothing else. It reads, changes and removes nothing the person has saved, and that route ignores cookies and never sets any.
- **That route skips the Origin check.** The check protects calls that a browser signs with cookies; another site cannot send this header without permission from Kolla, which it never gives. Every other route keeps the check.
- It ends when it is turned off or replaced, on "Sign out everywhere", when the owner turns the person off (for good, also if they are turned on again) and with the account. The key works only while its `sessions_from` is still the profile's, so a key made by a call under way at that moment is dead too. It has no last day: payments would then stop without a word.

### Data
| pk / sk | Fields | Life |
|---|---|---|
| `U#<id>` / `WAITKEY` | `hash`, `used`, `sessions_from` (the profile's, when the key was made) | until it is turned off |
| `U#<id>` / `WAIT#<id>` | `id`, `from`, `title`, `text`, `date` (Stockholm), `at`, `ttl` | until added or removed, at most 30 days |

- `title` is cut at 120 characters and `text` at 400, never refused: a refused payment is lost. Both empty means that the person tries the shortcut: the key counts as used and nothing is saved.
- `bank`: a text with a one-time code is not saved, and an amount straight after a word for balance is taken out first.
- The same payment within 60 seconds is one. The id follows from the payment and the minute, so two calls at the same moment write one item.
- Limits per person: 60 calls an hour, 60 put back an hour, 50 waiting, 10 new keys a day.
- A payment that is put back is cleaned and cut in the same way and keeps its last day (`at` + 30 days). Only balances are not taken out again: a second time can take the payment's own amount.
- The title, the text and the key are never logged and never in an address. A name read from a payment goes to `/api/brands` (Apple) only after the person has edited it: it can be a friend's name. `people.py` and `stats.py` never read `WAIT`.
- Plain text and not JSON, because a shortcut cannot escape a quote in a shop's name. Sent as a File with "Generate Hash" over the same text, it arrives byte for byte (tried in the iOS 27.2 simulator, with å, ä, ö and emoji).
- In `State` from an older saved copy both fields are missing. While `phone` is not `off`, the app refreshes after 5 seconds away instead of 60.
- Android: Kolla is in the share menu (`share_target`). `sw.js` answers `POST /share`, keeps the text in the cache `kolla-share-v1`, and the app reads it within 10 minutes into a filled-in add form. The text is forgotten when that form is closed or saved, or on signing out, so a bad connection or an ended sign-in does not lose it. It never reaches the server unless the person saves.
- The two shortcuts are made by `scripts/make-shortcuts.sh` and signed with the owner's Apple account. While `forEveryone` in `pages/profile/shortcuts.ts` is false, only the owner is offered to turn this on, and the privacy page leaves it out.

### Known limits
1. A text from a bank is saved as it was sent, apart from the codes and balances we recognise. Whoever runs the AWS account can read it, and backups keep it for up to 35 days after it is removed.
2. Whoever gets hold of a key can add up to 50 false payments that wait, and sees nothing. Turning it off ends that.
3. A tap where the phone gives neither shop nor amount looks like a try and is lost. So is a payment made without internet.

## The monthly email

- `POST /api/summaries` (no sign-in, `Origin` required) sends last month to everyone who is due, once. It answers `{sent, failed, left}`; call again while `left` is above 0. Only the 1st to the 5th. `.github/workflows/monthly-summary.yml` calls it.
- A mail goes only to the person it is about. Gmail's copy in the sender's mailbox is removed over IMAP (never the owner's own), and while that does not work, nothing is sent to others.
- `PUT /api/me {summary: false}` turns it off.

## Amendment (binding): purchases from the bank
`bank.py` reads accounts through Enable Banking, the licensed company between Kolla and the banks. It asks for account information only and never for payments.

| Route (all `owner`) | Answer |
|---|---|
| `GET /api/banks` | `{banks: string[]}`, the Swedish banks that work now. 409 `bank_off` without a key |
| `POST /api/banks/connect` `{bank}` | `{url}`, where the person approves. They come back to `/bank?code=&state=` |
| `POST /api/banks/finish` `{code, state}` | `{bank}`. The state works once, within an hour, for the person who got it: 400 `bad_state`. 409 `no_accounts` when the account is not linked at Enable Banking |
| `POST /api/banks/sync` | `{new}`. Each bank is asked at most every sixth hour, when the app opens |
| `DELETE /api/banks/:id` | 204. Ends the approval at the bank too, and tries again later when that fails |

- Booked purchases wait on Home as `from: "account"`, written like a payment from the phone, with `category` from the card networks' shop code. Incoming money and transfers between own accounts are left out. Their ids start with `ba4c`; `BANKTX#` remembers each for 400 days, so that none comes twice.
- "Add all" takes only what is clear: known category, kronor, not there already, and no bill from the same company with another sum. What is under Every month with the same sum is removed from the waiting ones.
- Saved: the bank's name, Enable Banking's ids and keyed hashes of account numbers. Never an account number, a balance or income.
- **Only the owner.** Without a contract Enable Banking shows only accounts that the owner has linked there. Before others may use it: the contract, the privacy page, and the routes' `auth`.
- `State.banks` is missing for those who cannot connect a bank, and while no key is stored.
