# Kolla

Kolla (Swedish for "take a look") shows what everything costs: bills, subscriptions, loans and purchases, in one simple place.
It works in the browser, as an app on the phone, and on Mac, Windows and Linux. In Swedish and English.

## How it is built

| Folder | What |
| --- | --- |
| `web/` | The app: Preact, TypeScript, Vite |
| `backend/` | The API: Python 3.13 in one AWS Lambda function, DynamoDB |
| `desktop/` | Mac, Windows and Linux apps: a small Tauri window around the site |
| `infra/bootstrap` | Applied once by hand: Terraform state and the role GitHub deploys with |
| `infra/app` | Everything else in AWS, applied by GitHub Actions |
| `docs/` | [The build contract](docs/CONTRACT.md), [companies and logos](docs/BRANDS.md) and [how to deploy](docs/DEPLOY.md) |

## Run it on your computer

Needs Node 22 or later and [uv](https://docs.astral.sh/uv/). No AWS account and no email: data lives in memory, and sign-in codes are
printed in the backend's terminal.

Use two terminals, both in the root of the repository. The API, on port 8000:

```sh
cd backend && uv run python -m app.dev
```

The app, on <http://localhost:5173>:

```sh
cd web && npm ci && npm run dev
```

## Check a change

```sh
(cd web && npm ci && npm test && npm run build)
(cd backend && uv run ruff check . && uv run ruff format --check . && uv run pytest)
```

Every pull request runs these checks, builds the Lambda package and checks the Terraform files. A merge to `main` deploys.

## Privacy

Anyone can create a free account with an email address. People see only their own data. The owner can add and remove people, but in the app
the owner never sees anyone's costs, or when someone uses Kolla.

The owner does see how many people use Kolla. How many use it, come back and get started is shown only for finished months, as a
range, and only with at least 20 people. Anyone can turn off being counted in Profile. The page `/privacy` in the app says what is saved, in plain words.

"In the app" matters: whoever runs the AWS account or reads the mailbox that sends the codes could technically see more. See
[who can see what](docs/DEPLOY.md#who-can-see-what).

Searching for a company that Kolla does not know sends the search words to Apple's App Store search, and nothing about the person.

## Licence

The code is under the [Apache License 2.0](LICENSE). Company names and logos are not: they belong to their owners. See
[companies and logos](docs/BRANDS.md#trademarks).
