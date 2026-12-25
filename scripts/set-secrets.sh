#!/usr/bin/env bash
# Asks for the three settings and stores them encrypted in AWS. Nothing is shown, logged or put on a command line.
set -euo pipefail

ask() {
  local value
  read -rsp "$2: " value
  echo
  value=${value//[[:space:]]/} # Google shows app passwords with spaces
  if [[ -z $value ]]; then
    echo "  skipped, nothing changed"
    return
  fi
  printf '%s' "$value" | aws ssm put-parameter --region eu-north-1 --name "$1" --type SecureString --overwrite \
    --value file:///dev/stdin >/dev/null
  echo "  saved"
}

echo "Typing is hidden. Press Enter to keep the current value."
ask /kolla/owner-email "Owner's email (the person who manages people)"
ask /kolla/gmail-user "Gmail address that sends the mail"
ask /kolla/gmail-password "Gmail app password (16 letters)"
