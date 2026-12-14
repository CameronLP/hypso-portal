#!/bin/sh
# HYPSO Viewer (the view-only copy of the portal): make it (the first time) or bring it up to the portal's data, then upload
# it and/or package it.
# Only what is new or changed is copied (RGBs, swath pictures, analysis pages, catalog); captures gone are removed.
# No accounts, basket, orders, requests or downloads in it: portal.demo --view-only leaves them out.
#
# For cron, e.g. every night:
#   30 3 * * * $HOME/hypso_prod/hypso-portal/scripts/viewer_sync.sh >> $HOME/HYPSO/portal/viewer_sync.log 2>&1
#
# Settings (all optional) in ~/HYPSO/portal/viewer.conf, as sh variables:
#   COPY=$HOME/demo_build/hypso-viewer     the copy; made here when it does not exist yet
#   DEST=user@host:/web/folk/user/hypso-viewer   rsync target; empty: no upload. Needs an SSH key (no password prompt in cron)
#   CONTAINER=1                            also package it as a container image (scripts/viewer_container.sh)
#   PYTHON=$HOME/hypso_prod/.venv/bin/python
#   OPTIONS="--analysis 999 --lossy 80 --map-only --name hypso-viewer"   the options the copy was made with
set -eu
CODE=$(cd "$(dirname "$0")/.." && pwd)
COPY=$HOME/demo_build/hypso-viewer
DEST=
CONTAINER=
PYTHON=$HOME/hypso_prod/.venv/bin/python
OPTIONS="--analysis 999 --lossy 80 --map-only --name hypso-viewer"
CONF=${VIEWER_CONF:-$HOME/HYPSO/portal/viewer.conf}
[ -f "$CONF" ] && . "$CONF"

mkdir -p "$(dirname "$COPY")"
exec 9>"$COPY.lock"                       # one at a time; viewer_container.sh waits for it too
flock -n 9 || { echo "$(date -u +%FT%TZ) a sync is running already"; exit 0; }
cd "$CODE"
if [ -f "$COPY/catalog/captures.json" ]; then
    echo "$(date -u +%FT%TZ) updating $COPY"
    # shellcheck disable=SC2086
    nice -n 10 "$PYTHON" -m portal.demo "$COPY" --update --view-only $OPTIONS  # stops (no upload) if private paths are found
else
    # the first time: the whole copy (hours with --analysis 999), made beside it and renamed only when finished
    [ -e "$COPY" ] && { echo "$COPY exists but is not a finished copy: remove it first"; exit 1; }
    rm -rf "$COPY.new"
    echo "$(date -u +%FT%TZ) making $COPY"
    # shellcheck disable=SC2086
    nice -n 10 "$PYTHON" -m portal.demo "$COPY.new" --view-only $OPTIONS
    mv "$COPY.new" "$COPY"
fi
find "$COPY" -name '.*.part' -delete       # left by a slim that was stopped

if [ -n "$DEST" ]; then
    echo "$(date -u +%FT%TZ) uploading to $DEST"
    # --delete-before: frees the old files first (web space quota); dot files (locks, parts) stay here
    rsync -a --delete-before --exclude '.*' -e "ssh -o BatchMode=yes" "$COPY/" "$DEST/"
fi
if [ -n "$CONTAINER" ]; then
    exec 9>&-                             # the packaging takes the lock itself
    "$CODE/scripts/viewer_container.sh" "$COPY"
fi
echo "$(date -u +%FT%TZ) done"
