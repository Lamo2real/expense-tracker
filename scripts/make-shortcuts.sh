#!/usr/bin/env bash
# Makes the two iPhone shortcuts that send payments to Kolla, and signs them with the Apple account of this Mac,
# because an iPhone refuses unsigned ones. Apple gets the files; they hold the site's address and no key.
# Usage: scripts/make-shortcuts.sh https://the-site
set -euo pipefail

site=${1:?Usage: scripts/make-shortcuts.sh https://the-site}
[[ $site == https://* ]] || { echo "The address must start with https://" >&2; exit 1; }
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

for kind in tap bank; do
  python3 "$here/shortcut.py" "$site" "$kind" "$work/$kind.shortcut"
  shortcuts sign --mode anyone --input "$work/$kind.shortcut" --output "$work/kolla-$kind.shortcut"
done
mv "$work"/kolla-*.shortcut "$here/../web/public/"
echo "DONE: web/public/kolla-tap.shortcut and kolla-bank.shortcut are ready to try on an iPhone."
