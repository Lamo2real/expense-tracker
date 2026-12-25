# Kolla

Kolla (Swedish for "take a look") shows what your home costs: bills, subscriptions, loans and purchases, in one simple place.
It works in the browser, as an app on the phone, and on Mac and Windows. In Swedish and English.

## How it is built

| Folder | What |
| --- | --- |
| `web/` | The app: Preact, TypeScript, Vite |
| `backend/` | The API: Python 3.13 in one AWS Lambda function, DynamoDB |
| `desktop/` | Mac and Windows apps: a small Tauri window around the site |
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

Anyone can create a free account with an email address. People see only their own data. The owner can add and remove people, but never sees anyone's costs.
Searching for a company that Kolla does not know sends the search words to Apple's App Store search, and nothing about the person.

## Licence

The code is under the [Apache License 2.0](LICENSE). Company names and logos are not: they belong to their owners. See
[companies and logos](docs/BRANDS.md#trademarks).
