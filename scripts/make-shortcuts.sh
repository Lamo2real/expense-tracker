#!/usr/bin/env bash
# Makes the two iPhone shortcuts that send payments to Kolla, and signs them with the Apple account of this Mac,
# because an iPhone refuses unsigned ones. Apple gets the files; they hold the site's address and no key.
# Usage: scripts/make-shortcuts.sh https://the-site
set -euo pipefail

site=${1:?Usage: scripts/make-shortcuts.sh https://the-site}
[[ $site == https://* ]] || { echo "The address must start with https://" >&2; exit 1; }
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
mkdir "$work/signed"
trap 'rm -rf "$work"' EXIT

# The iPhone names a shortcut after its file, and the steps in Profile say "Kolla".
for kind in tap bank; do
  name=Kolla; [[ $kind == tap ]] || name=Kolla-bank
  python3 "$here/shortcut.py" "$site" "$kind" "$work/$kind.shortcut"
  # Apple's signing service sometimes answers with error 500, and works a moment later.
  for try in 1 2 3 4 5; do
    shortcuts sign --mode anyone --input "$work/$kind.shortcut" --output "$work/signed/$name.shortcut" && break
    [[ $try -lt 5 ]] || { echo "Apple did not sign the shortcut. Nothing has changed; try again later." >&2; exit 1; }
    sleep $((try * 3))
  done
done
mv "$work"/signed/*.shortcut "$here/../web/public/"
echo "DONE: web/public/Kolla.shortcut and Kolla-bank.shortcut are ready to try on an iPhone."
