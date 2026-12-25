#!/usr/bin/env bash
# Uploads web/dist so that every visitor always gets a complete version: hashed files first, index.html last.
# Usage: deploy-web.sh live-since <bucket>
#        deploy-web.sh upload <bucket> <distribution id>
#        deploy-web.sh prune <bucket> <answer of live-since from before the upload>
set -euo pipefail
cd "$(dirname "$0")/../web/dist"

command=$1
bucket=$2

content_type() {
  case $1 in
    *.html) echo "text/html; charset=utf-8" ;;
    *.js) echo "text/javascript; charset=utf-8" ;;
    *.css) echo "text/css; charset=utf-8" ;;
    *.json) echo "application/json" ;;
    *.webmanifest) echo "application/manifest+json" ;;
    *.svg) echo "image/svg+xml" ;;
    *.png) echo "image/png" ;;
    *.webp) echo "image/webp" ;;
    *.ico) echo "image/x-icon" ;;
    *.woff2) echo "font/woff2" ;;
    *.shortcut) echo "application/x-apple-shortcut" ;;
    *.txt) echo "text/plain; charset=utf-8" ;;
    *) echo "No content type known for $1" >&2; return 1 ;;
  esac
}

put() {
  local type
  type=$(content_type "$1")
  aws s3 cp "$1" "s3://$bucket/$1" --only-show-errors --content-type "$type" --cache-control "$2"
}

# A whole folder, with one call per file type, so the many small files go up in parallel.
put_folder() {
  local folder=$1 cache=$2 extension type
  find "$folder" -type f -not -name ".*" | sed 's/.*\.//' | sort -u | while read -r extension; do
    type=$(content_type "x.$extension")
    aws s3 cp "$folder" "s3://$bucket/$folder" --recursive --only-show-errors --exclude "*" --include "*.$extension" \
      --content-type "$type" --cache-control "$cache"
  done
}

# Changes when a logo does, and when their cache time does.
logos_version() {
  { echo "$1"; find logos -type f -not -name ".*" -print0 | LC_ALL=C sort -z | xargs -0 sha256sum; } | sha256sum | cut -d ' ' -f 1
}

upload() {
  local distribution=$1 file id logos old_logos
  local logo_cache="public, max-age=2592000" # no hash in the name, so these can change
  local -a others=() paths=("/" "/index.html")

  put_folder assets "public, max-age=31536000, immutable"

  # There are thousands of logos, so they stay as they are, also in the edge caches, unless one changed.
  logos=$(logos_version "$logo_cache")
  old_logos=$(aws s3 cp "s3://$bucket/logos.version" - 2>/dev/null) || old_logos=
  if [[ $logos != "$old_logos" ]]; then
    # Gone until everything is done, so that the deploy after one that stopped halfway sends the logos again.
    aws s3 rm "s3://$bucket/logos.version" --only-show-errors
    put_folder logos "$logo_cache"
    paths+=("/logos/*")
  fi

  while read -r file; do
    others+=("$file")
    case $file in
      sw.js | *.webmanifest) put "$file" "no-cache" ;;
      *) put "$file" "public, max-age=86400" ;;
    esac
  done < <(find . -type f -not -path "./assets/*" -not -path "./logos/*" -not -name index.html -not -name ".*" | sed 's|^\./||' | sort)
  put index.html "no-cache"

  paths+=("${others[@]/#//}")
  id=$(aws cloudfront create-invalidation --distribution-id "$distribution" --paths "${paths[@]}" \
    --query Invalidation.Id --output text)
  aws cloudfront wait invalidation-completed --distribution-id "$distribution" --id "$id"

  if [[ $logos != "$old_logos" ]]; then
    printf %s "$logos" | aws s3 cp - "s3://$bucket/logos.version" --only-show-errors --content-type text/plain
  fi
}

# Removes hashed files that are in neither this release nor the one before it: people may still have that one open.
prune() {
  local before=$1 key
  [[ -n $before ]] || return 0
  aws s3api list-objects-v2 --bucket "$bucket" --prefix assets/ \
    --query "Contents[?LastModified<'$before'].[Key]" --output text | while read -r key; do
    if [[ $key == assets/* && ! -e $key ]]; then
      aws s3 rm "s3://$bucket/$key" --only-show-errors
    fi
  done
}

# When the upload of the release that is live now began (an hour of margin). Empty before the first release.
live_since() {
  local modified
  modified=$(aws s3api list-objects-v2 --bucket "$bucket" --prefix index.html \
    --query "Contents[?Key=='index.html'].LastModified | [0]" --output text)
  if [[ $modified != None ]]; then date -u -d "$modified - 1 hour" +%Y-%m-%dT%H:%M:%S; fi
}

case $command in
  upload) upload "$3" ;;
  prune) prune "$3" ;;
  live-since) live_since ;;
  *) echo "Unknown command: $command" >&2; exit 1 ;;
esac
