#!/usr/bin/env bash
# Checks that a deployed site works. Usage: smoke.sh https://<site>
set -euo pipefail
url=${1%/}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

fail() { echo "FAILED: $1" >&2; exit 1; }
get() { curl --silent --show-error --max-time 20 --retry 5 --retry-delay 3 --retry-all-errors "$@"; }

get --fail --dump-header "$work/headers" --output "$work/index.html" "$url/"
grep -qi '^content-type: text/html' "$work/headers" || fail "the front page is not HTML"
grep -qi '^content-security-policy:' "$work/headers" || fail "security headers are missing"

script=$(grep -o '/assets/[^"]*\.js' "$work/index.html" | head -n 1) || fail "the front page has no script"
get --fail --dump-header "$work/headers" --output /dev/null "$url$script"
grep -qi '^content-type: text/javascript' "$work/headers" || fail "$script has the wrong type"
grep -qi '^cache-control:.*immutable' "$work/headers" || fail "$script is not cached for good"

get --fail --output "$work/route.html" "$url/costs"
cmp -s "$work/index.html" "$work/route.html" || fail "/costs does not open the app"

# Signed out, the API must answer 401 itself. A 403 would come from AWS: CloudFront may not call the function.
for path in /api/state /api/owner/stats; do
  status=$(get --output /dev/null --write-out '%{http_code}' "$url$path")
  [[ $status == 401 ]] || fail "$path answered $status, expected 401"
done

# Writes are signed with a hash of the body, so they can fail alone. This address does not exist, so nothing is stored.
body='{}'
status=$(get --request POST --data "$body" --header "content-type: application/json" \
  --header "x-amz-content-sha256: $(printf %s "$body" | shasum -a 256 | cut -d ' ' -f 1)" \
  --output "$work/answer" --write-out '%{http_code}' "$url/api/none")
[[ $status == 404 ]] || fail "POST /api/none answered $status, expected 404"
grep -q '"not_found"' "$work/answer" || fail "POST /api/none was not answered by the API"

# A phone sends payments with a key instead of cookies. "no_key" would mean that its header does not arrive.
status=$(get --request POST --data "$body" --header "content-type: application/json" \
  --header "x-kolla-key: made-up" \
  --header "x-amz-content-sha256: $(printf %s "$body" | shasum -a 256 | cut -d ' ' -f 1)" \
  --output "$work/answer" --write-out '%{http_code}' "$url/api/waiting?from=tap")
[[ $status == 401 ]] || fail "POST /api/waiting answered $status, expected 401"
grep -q '"bad_key"' "$work/answer" || fail "the phone's key did not reach the API"

echo "OK: $url"
