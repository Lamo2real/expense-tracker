#!/usr/bin/env bash
# Asks for the three settings and stores them encrypted in AWS. Nothing is logged or put on a command line.
set -euo pipefail

# Keys left in the terminal by another login win over AWS_PROFILE, and would point to the wrong account.
if [[ -n ${AWS_PROFILE:-} ]]; then unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN; fi

atom="[A-Za-z0-9!#\$%&'*+/=?^_\`{|}~-]+"
email="^$atom(\.$atom)*@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+\$" # as in backend/app/auth.py, which also limits the length
password='^[A-Za-z]{16}$'

read_secret() { aws ssm get-parameter --region eu-north-1 --name "$1" --with-decryption --query Parameter.Value --output text; }

# Usage: ask <parameter> <question> <pattern> <what is wrong> <how to read> [<used when nothing is stored yet>]
ask() {
  local value stored question=$2
  stored=$(read_secret "$1")
  if [[ $stored == unset && -n ${6:-} ]]; then question="$2, Enter for $6"; fi
  while true; do
    read "$5" -rp "$question: " value
    [[ $5 != -s ]] || echo
    value=${value//[[:space:]]/} # Google shows app passwords with spaces
    if [[ -z $value && $stored == unset ]]; then
      value=${6:-}
      if [[ -z $value ]]; then
        echo "  This one is needed. Nothing is stored yet, and no code can be sent without it. (Ctrl-C stops.)"
        continue
      fi
    elif [[ -z $value ]]; then
      echo "  skipped, nothing changed"
      return
    fi
    if [[ $value =~ $3 ]]; then break; fi
    echo "  $4 Try again."
  done
  printf '%s' "$value" | aws ssm put-parameter --region eu-north-1 --name "$1" --type SecureString --overwrite \
    --value file:///dev/stdin >/dev/null
  echo "  saved"
}

# Without this, the wrong AWS account would get new parameters that nothing reads. The error of an expired login stays visible.
if ! aws ssm get-parameter --region eu-north-1 --name /kolla/owner-email --query Parameter.Name --output text >/dev/null; then
  echo "Could not read /kolla/owner-email in this AWS account. Deploy first, or choose the right account with AWS_PROFILE." >&2
  exit 1
fi

echo "Press Enter to keep the current value. The password is hidden while you type."
ask /kolla/owner-email "Owner's email (the person who manages people)" "$email" "That is not an email address." -e
ask /kolla/gmail-user "Gmail address that sends the mail" "$email" "That is not an email address." -e "$(read_secret /kolla/owner-email)"
echo "The app password is not your normal password. Make one at https://myaccount.google.com/apppasswords"
ask /kolla/gmail-password "Gmail app password (16 letters)" "$password" "An app password is exactly 16 letters." -s

# Logs in to Gmail with what is stored now, so a wrong password shows here and not as a code that never comes.
user=$(read_secret /kolla/gmail-user)
pass=$(read_secret /kolla/gmail-password)
if [[ $user == unset || $pass == unset ]]; then
  echo "NOT READY: the Gmail address or the app password is still missing. Run this again." >&2
  exit 1
fi
status=0
printf 'user = "%s:%s"\n' "$user" "$pass" | curl -sS --max-time 20 -o /dev/null -X NOOP -K - smtps://smtp.gmail.com:465 2>/dev/null || status=$?
case $status in
  67) echo "NOT READY: Gmail said no to this address and app password. Make a new app password and run this again." >&2; exit 1 ;;
  0) echo "READY: Gmail accepted the login. Kolla uses it within 5 minutes." ;;
  *) echo "Saved, but Gmail could not be reached to test it (curl $status)." >&2; exit 1 ;;
esac
