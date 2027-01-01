#!/usr/bin/env bash
# Stores the key to Enable Banking, encrypted in AWS, and tries it. Nothing is logged or put on a command line.
# Usage: scripts/set-bank.sh <the .pem file that Enable Banking gave you>
set -euo pipefail

if [[ -n ${AWS_PROFILE:-} ]]; then unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN; fi

file=${1:-}
if [[ ! -f $file ]]; then
  echo "Which file? Enable Banking saved it in Downloads when you registered: scripts/set-bank.sh ~/Downloads/<name>.pem" >&2
  exit 1
fi
if ! openssl rsa -in "$file" -check -noout >/dev/null 2>&1; then
  echo "That file is not a private key." >&2
  exit 1
fi
id='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
app=$(basename "$file" .pem) # the file is named after the application
while [[ ! $app =~ ^$id$ ]]; do read -rp "Application ID (shown at enablebanking.com): " app; done

# Tried before it is saved, so that a wrong key never replaces one that works.
base64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
now=$(date +%s)
head=$(printf '{"typ":"JWT","alg":"RS256","kid":"%s"}' "$app" | base64url)
claims=$(printf '{"iss":"enablebanking.com","aud":"api.enablebanking.com","iat":%s,"exp":%s}' "$now" $((now + 300)) | base64url)
signature=$(printf '%s.%s' "$head" "$claims" | openssl dgst -sha256 -sign "$file" | base64url)
status=$(printf 'header = "authorization: Bearer %s.%s.%s"\n' "$head" "$claims" "$signature" |
  curl -sS --max-time 20 -o /dev/null -w '%{http_code}' -K - https://api.enablebanking.com/application) || status=000
case $status in
  200) ;;
  000) echo "Enable Banking could not be reached. Nothing is saved; try again." >&2; exit 1 ;;
  *) echo "Enable Banking said no to this key (answer $status). Nothing is saved. Is it the file for application $app?" >&2; exit 1 ;;
esac

save() { aws ssm put-parameter --region eu-north-1 --name "$1" --type SecureString --overwrite --value file:///dev/stdin >/dev/null; }
if ! aws ssm get-parameter --region eu-north-1 --name /kolla/bank-app --query Parameter.Name --output text >/dev/null; then
  echo "Could not read /kolla/bank-app in this AWS account. Log in, or choose the right account with AWS_PROFILE." >&2
  exit 1
fi
openssl pkcs8 -topk8 -nocrypt -in "$file" | save /kolla/bank-key
printf '%s' "$app" | save /kolla/bank-app
echo "READY: the key works and is stored. In 5 minutes, open Kolla and go to Profil: Din bank."
echo "Then delete the file: whoever has it can use your connection to Enable Banking."
