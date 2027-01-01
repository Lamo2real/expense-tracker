# Deploy

After the one-time setup, every push to `main` deploys by itself. No AWS keys are stored in GitHub: each run gets a short-lived role
that only the `main` branch of this repository can use.

## One-time setup

You need admin access to the AWS account, Terraform 1.11 or later, the AWS CLI and the GitHub CLI (`gh`), both signed in.
Run everything from the root of the repository. Region: `eu-north-1`.

If your admin access is a named AWS profile, run `export AWS_PROFILE=<name>` first, in every new terminal. Otherwise the commands and
`scripts/set-secrets.sh` use the default profile, which may be another account.

### 1. Create the state bucket and the deploy role

```sh
aws iam list-open-id-connect-providers
```

If the list has `token.actions.githubusercontent.com`, it is reused and never changed. If not, add
`-var create_oidc_provider=true` to the `apply` below, and to every later one.

```sh
terraform -chdir=infra/bootstrap init
terraform -chdir=infra/bootstrap apply
```

In a fork, also set `-var github_subject=...`. Take the `sub_claim_prefix` from
`gh api repos/OWNER/REPO/actions/oidc/customization/sub` and add `:ref:refs/heads/main`.

### 2. Move the bootstrap state into the bucket

So that it does not live on one computer only. Git ignores the file this creates.

```sh
cat > infra/bootstrap/backend_override.tf <<EOF
terraform {
  backend "s3" {
    bucket       = "kolla-tfstate-$(aws sts get-caller-identity --query Account --output text)"
    key          = "bootstrap/terraform.tfstate"
    region       = "eu-north-1"
    use_lockfile = true
  }
}
EOF
terraform -chdir=infra/bootstrap init -migrate-state
rm infra/bootstrap/terraform.tfstate*
```

Delete the local files only after Terraform says the move succeeded.

**On another computer or in a fresh clone,** the file is missing, and Terraform would plan to create everything again. Before any other
`infra/bootstrap` command, create the file with the `cat` command above and run `terraform -chdir=infra/bootstrap init`.

### 3. Tell GitHub which account to use

```sh
aws sts get-caller-identity --query Account --output text | gh secret set AWS_ACCOUNT_ID
```

It is a secret and not a variable because the logs of a public repository are public, and GitHub hides secrets in them.

Optional:

| Name | Kind | What |
| --- | --- | --- |
| `DOMAIN_NAME` | variable | Your own domain, see below. |
| `CERTIFICATE_ARN` | secret | The certificate for that domain. |

Set them with `gh secret set NAME` (it asks for the value) or `gh variable set NAME`.

Anyone who can push to `main` can deploy, so protect it: GitHub > Settings > Rules > Rulesets, require a pull request and the checks
`web`, `backend` and `terraform`.

Under Settings > Advanced Security, turn on **Dependabot alerts** and **Dependabot security updates**. Every package is pinned to one version, so
without them nobody hears about a security hole in one. `.github/dependabot.yml` covers only the GitHub actions, once a month.

### 4. Get told when something breaks

Without this, alarms and cost warnings reach nobody, and every deploy shows a warning about it. Each command asks for the value:

```sh
gh secret set ALARM_EMAIL
gh variable set MONTHLY_BUDGET_USD
```

| Name | What |
| --- | --- |
| `ALARM_EMAIL` | Gets a mail when the API fails, is slow or cannot send mail. |
| `MONTHLY_BUDGET_USD` | A number, for example `10`. Warns when 80 % of it is spent, and when the forecast for the month is above it. It counts the whole AWS account, a few times a day. Needs `ALARM_EMAIL`. |

They take effect at the next deploy. **AWS then sends a mail with a link to that address: open it and confirm,** or no alarm arrives.

### 5. Deploy

Merge to `main`, or start it by hand: `gh workflow run deploy.yml`. The first run takes several minutes. Then show the address:

```sh
terraform -chdir=infra/app init -backend-config="bucket=$(terraform -chdir=infra/bootstrap output -raw state_bucket)"
terraform -chdir=infra/app output -raw url
```

When other projects share the AWS account, now narrow the deploy role to Kolla's own CloudFront parts:

```sh
terraform -chdir=infra/bootstrap apply -var "cloudfront_parts=$(terraform -chdir=infra/app output -json cloudfront_parts)"
```

Until then it could also change those of other projects. Every later `apply` of `infra/bootstrap` needs the same `-var` (and
`create_oidc_provider`, if you used it), or the role becomes wide again. Before a deploy that replaces one of these parts, apply without
it once.

### 6. Turn on email

Kolla sends sign-in codes and invites from a Gmail account. Use a separate account made only for this, that nobody reads.

**Whoever can read that mailbox can probably open people's accounts:** they can ask for a sign-in code for any
address and read it there, and an invite link works for 7 days. The mailbox can also show who signed in and when. No code in Kolla can prevent this, so do not
add the account to a phone or a mail app, do not forward its mail, and do not share its password.

1. Sign in to that account and turn on 2-Step Verification: <https://myaccount.google.com/signinoptions/two-step-verification>
2. Open <https://myaccount.google.com/apppasswords>, write `Kolla` as the name and choose **Create**.
3. Keep the window with the 16 letters open. Google shows them only once.
4. Run this and answer the three questions:

```sh
scripts/set-secrets.sh
```

Only the password is hidden while you type. A wrong answer is asked again. The values never reach the shell history, the process list or
a file. They are stored encrypted in SSM Parameter Store. Run it again to change one; press Enter to keep the others. A change works
within five minutes, without a deploy.

Now open the site and sign in with the owner's email. That creates the owner.

Then check once whether Gmail keeps what Kolla sends: sign in to the sender account and look in **Sent**. If the code you just got is
there, so is every later code and invite, for anyone who opens that mailbox. Delete them, empty the trash, and stay out of the account.

If Google says app passwords are not available, 2-Step Verification is off, uses only security keys, or a company manages the account.
Changing the Google password removes all app passwords: make a new one and run the script again.

### 7. The Mac, Windows and Linux apps

Nothing to do. The first deploy starts the workflow `Desktop apps`, which reads the site's address and builds it into the apps. They end
up at `/downloads/Kolla.dmg`, `/downloads/Kolla-Setup.exe` and `/downloads/Kolla.deb`, usually within half an hour. `Kolla.deb` is for
Ubuntu 24.04 or later and Debian 13 or later, on x86_64. Other Linux systems install Kolla from the browser.

They are built again when something in `desktop/` changes, and on the next deploy if a file is missing or was built for another address.
If a build fails while the old files are still there, nothing starts it again. Start it by hand: `gh workflow run desktop.yml`.

## Your own domain

Do this before people join: passkeys and installed apps belong to one address and do not follow to a new one.

1. Request a certificate for the domain in ACM, in region **us-east-1**, and wait until it is issued.
2. Set `DOMAIN_NAME` and `CERTIFICATE_ARN`, then run the deploy.
3. Point the domain's DNS (CNAME or alias) at `terraform -chdir=infra/app output -raw distribution_domain`, then run the deploy again.
   The first of the two runs fails its smoke test, because the domain does not lead anywhere yet.

The second run also starts new desktop apps for the new address. People who installed the old ones must download them again.

## The release with owner statistics

- **Everyone signs in once more,** also the owner, because the sign-in cookies are new. Nothing else is lost. After that, only a device
  that has not been used for a month asks again.
- **Counting starts at the release.** The month it starts in has no figure for who came back, and ranges need at least 20 people.
- `infra/bootstrap` does not have to be applied again.
- **If you must revert this release,** keep the line `"dynamodb:BatchGetItem",` in `infra/app/api.tf`. Without it, every signed-in person
  gets errors while the revert deploys, because the right goes away before the old code is live. Remove the line in a later deploy.
- **Before you tell people,** install `Kolla.deb` on a clean Ubuntu 24.04, sign in with a code, close it and open it: you should still be
  signed in.
- The privacy page has an address for questions, but does not name who runs Kolla. Decide whether to add that.

## Who can see what

In the app, the owner never sees anyone's costs, or when someone uses Kolla. Outside the app, two places show more: the sender mailbox
(step 6), and the AWS account, where an admin can read the table, its logs and its backups. Give as few people as possible access to them.

The ranges on the owner's page need at least 20 people, but accounts are free. An owner who makes about 19 accounts of their own can find out
whether one other person used Kolla in a finished month, got started, or tapped Download. No code in Kolla prevents this. The other limits
are in [CONTRACT.md](CONTRACT.md#known-limits).

## When something is wrong

- **A bad release:** revert the commit on `main`. That deploys the version before it. To revert the release with owner statistics, first
  read [its section](#the-release-with-owner-statistics): one line must stay.
- **Test a site by hand:** `scripts/smoke.sh https://<site>`
- **Read the API's log:** `aws logs tail /aws/lambda/kolla-api --since 1h --region eu-north-1`. It is kept for 7 days, because its lines hold times and routes.
- **No code arrives:** look for `mail failed` or `invite failed` in the API's log. `ALARM_EMAIL` gets an alarm for them too.
  - `SMTPAuthenticationError`: make a new app password and run `scripts/set-secrets.sh` again.
  - `not configured`: the Gmail address is missing or wrong. Run the script.
  - `no ... mails left today`: that share of the day's mails is used up. It starts again after a day.
- **Another owner:** change the owner's email with `scripts/set-secrets.sh`, wait five minutes, then sign out and sign in with a code. The
  previous owner becomes an ordinary user.
- **The new owner cannot sign in:** their old account may have been half deleted. Set the address back to the previous owner with the same
  script, wait five minutes, sign in, delete that person again under People, and then change the owner once more.
- **`AccessDenied` in a deploy:** `infra/app` uses something new. Add that one permission in `infra/bootstrap/deploy_role.tf` and apply
  it by hand; the deploy role cannot change its own permissions.
- **`Error acquiring the state lock`:** a deploy was stopped halfway. When no deploy is running, run `init` for `infra/app` as in step 5,
  then `terraform -chdir=infra/app force-unlock <ID>` with the ID from the error, and deploy again.
- **`Instance cannot be destroyed` for `aws_dynamodb_table.main`** after a failed first deploy: the table exists, but Terraform marked it as
  broken. Run `init` as above, then `terraform -chdir=infra/app untaint aws_dynamodb_table.main`, and deploy again.
- **Lost data:** see the next section.
- The deploy role cannot delete the table or the secrets. Only an admin can.

## Lost data

AWS keeps every second of the last 35 days, but it always restores into a new table, which Kolla cannot use. So restore a copy and move only
people's costs back. **Never delete `kolla`, and never copy everything:** that would bring back deleted people, old sessions, codes and
invites. You need admin access. Try it once before you need it.

1. Stop what does the damage first, for example by reverting a bad release.
2. Restore a copy from just before the damage. Change the time; the end is the time zone, `+02:00` in summer:

   ```sh
   aws dynamodb restore-table-to-point-in-time --region eu-north-1 --source-table-name kolla \
     --target-table-name kolla-restore --restore-date-time 2026-01-31T14:05:00+01:00
   ```

3. Wait until this prints `ACTIVE`. It can take from some minutes to hours:

   ```sh
   aws dynamodb describe-table --region eu-north-1 --table-name kolla-restore --query Table.TableStatus --output text
   ```

4. Compare. This asks for one person's email, or everyone, and only counts. It never shows anyone's costs:

   ```sh
   cd backend && uv run python restore.py
   ```

5. Run it again with what you need. `--missing` brings back what is gone, also things people deleted themselves since then. `--changed` puts
   the old version back, and undoes what people changed themselves since then. What they added since stays.
6. Run step 4 again to see that it worked. Open Kolla, or ask the person, and check that the costs are right. Then delete the copy:

   ```sh
   aws dynamodb delete-table --region eu-north-1 --table-name kolla-restore
   ```

It covers bills, subscriptions, loans, purchases and spending limits. Income, names and accounts are not touched.

## Connect your bank (optional)

Only the owner can use this. Without a contract, Enable Banking shows only the accounts you link there yourself.

1. Sign in at <https://enablebanking.com/sign-in> and register an API application: **production**, a key made in the browser, redirect
   URL `https://<your address>/bank`, and `https://<your address>/privacy` for both privacy and terms. A `.pem` file is saved in Downloads.
2. On the application, choose "Activate by linking accounts" and link every account Kolla should read.
3. Run `scripts/set-bank.sh ~/Downloads/<application id>.pem`. It tries the key before it saves it. Then delete the file.
4. In Kolla: Profile, Your bank. The approval has to be renewed at least every 180 days; Kolla says when.
