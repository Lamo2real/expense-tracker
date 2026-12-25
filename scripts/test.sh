#!/usr/bin/env bash
# Tests set-secrets.sh, deploy-web.sh and two steps of deploy.yml against a fake "aws" that only writes down what it was asked to do.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

fail() { echo "FAILED: $1" >&2; cat "$work/calls" >&2; exit 1; }
called() { grep -qF -- "$1" "$work/calls"; }

mkdir -p "$work/bin" "$work/scripts" "$work/web/dist/assets" "$work/web/dist/logos"
cat > "$work/bin/aws" <<'AWS'
#!/usr/bin/env bash
echo "$*" >> "$WORK/calls"
case "$*" in
  "ssm get-parameter"*) [[ ! -e $WORK/elsewhere ]] ;;
  "ssm put-parameter"*) echo "stored $(cat)" >> "$WORK/calls" ;;
  "s3 cp s3://b/logos.version -") cat "$WORK/marker" ;;
  "s3 cp - s3://b/logos.version"*) cat > "$WORK/marker" ;;
  "s3 rm s3://b/logos.version"*) rm -f "$WORK/marker" ;;
  "s3api head-object"*) grep -qF "$6 " "$WORK/apps" && sed -n "s|^$6 ||p" "$WORK/apps" ;;
  "cloudfront create-invalidation"*) [[ ! -e $WORK/broken ]] && echo I1 ;;
esac
AWS
# The login test of set-secrets.sh must not reach Gmail from here.
printf '#!/usr/bin/env bash\ncat > /dev/null\n' > "$work/bin/curl"
chmod +x "$work/bin/aws" "$work/bin/curl"
export WORK=$work PATH="$work/bin:$PATH"

# Settings: spaces go away, Enter skips, and a wrong answer is asked again instead of stored.
: > "$work/calls"
"$here/set-secrets.sh" > /dev/null 2>&1 <<< $'owner-at-example\nan..owner@example.com\n.owner@example.com\n\e[Downer@example.com\nowner@example.com\n\nhunter2\nabcd efgh ijkl mnop'
[[ $(grep '^stored' "$work/calls") == $'stored owner@example.com\nstored abcdefghijklmnop' ]] || fail "set-secrets.sh stored something else"
: > "$work/calls"
touch "$work/elsewhere"
if "$here/set-secrets.sh" > /dev/null 2>&1 <<< $'owner@example.com\n\n\n'; then fail "another AWS account must stop set-secrets.sh"; fi
if called put-parameter; then fail "nothing may be stored in another AWS account"; fi

# Logos: sent the first time, after a change and after a deploy that stopped halfway, but not otherwise.
cp "$here/deploy-web.sh" "$work/scripts/"
touch "$work/web/dist/"{index.html,sw.js,kolla-tap.shortcut,assets/a.js}
echo 1 > "$work/web/dist/logos/a.webp"
sent_logos() { called "s3 cp logos " && called "/logos/*"; }
upload() { : > "$work/calls"; "$work/scripts/deploy-web.sh" upload b D1; }

upload
sent_logos || fail "the first deploy must send the logos"
touch -t 203001010000 "$work/web/dist/logos/a.webp"
upload
if called "s3 cp logos " || called "/logos/*"; then fail "unchanged logos were sent again"; fi
called "s3 cp index.html" || fail "the site itself must always be sent"
echo 2 > "$work/web/dist/logos/a.webp"
touch "$work/broken"
if upload; then fail "a failed invalidation must stop the deploy"; fi
sent_logos || fail "changed logos were not sent"
rm "$work/broken"
echo 1 > "$work/web/dist/logos/a.webp"
upload
sent_logos || fail "going back after a deploy that stopped halfway must send the old logos"

# Desktop apps: built again when any one of the files is missing or opens another address, but not otherwise.
sed -n '/^        id: desktop$/,/^        env:$/s/^          //p' "$here/../.github/workflows/deploy.yml" > "$work/step.sh"
builds() {
  : > "$work/output"
  BUCKET=b URL=https://new.example GITHUB_OUTPUT="$work/output" bash -e "$work/step.sh"
  grep -qx build=true "$work/output"
}
apps() { for file in Kolla.dmg Kolla.deb Kolla-Setup.exe; do echo "downloads/$file https://new.example"; done; }
apps > "$work/apps"
if builds; then fail "apps that are all there must not be built again"; fi
for file in Kolla.dmg Kolla.deb Kolla-Setup.exe; do
  apps | grep -vF "$file" > "$work/apps"
  builds || fail "a missing $file must start a build"
  apps | sed "/$file/s/new/old/" > "$work/apps"
  builds || fail "a $file for another address must start a build"
done

# Alarms: a deploy warns when nobody would hear about them, and still goes on.
sed -n '/^          # Optional settings/,/^          terraform init/{/terraform init/d;p;}' "$here/../.github/workflows/deploy.yml" > "$work/step.sh"
warnings() { ALARM_EMAIL=$1 MONTHLY_BUDGET_USD=$2 bash -e "$work/step.sh" | grep -c '^::warning::' || true; }
[[ $(warnings "" "") == 2 ]] || fail "a deploy without ALARM_EMAIL and MONTHLY_BUDGET_USD must warn"
[[ $(warnings a@example.com "") == 1 ]] || fail "a deploy without MONTHLY_BUDGET_USD must warn"
[[ $(warnings a@example.com 10) == 0 ]] || fail "a deploy with both settings must not warn"

echo "OK"
