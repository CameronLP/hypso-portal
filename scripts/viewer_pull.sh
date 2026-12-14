#!/bin/sh
# Update a HYPSO Viewer elsewhere (a laptop, a web server) from the internal portal, in one command: the portal's machine
# brings its viewer copy up to the current portal (viewer_sync.sh: site, catalog, pictures, values, analysis pages), then
# the copy is pulled here; only what changed is sent, nothing but the viewer's files (no NetCDF, logs or CSV).
#   scripts/viewer_pull.sh HOST [HERE]
#   HOST  the portal's machine, as ssh knows it (an SSH key: no password prompt in between)
#   HERE  the viewer here (default ~/hypso-viewer)
# PORTAL=path of hypso-portal on HOST (default hypso_prod/hypso-portal), COPY=the copy on HOST (default demo_build/hypso-viewer;
# both from the home folder there, or absolute).
# IMAGE=1 then builds the container image here (podman, or ENGINE=docker): podman run -d -p 8080:8080 hypso-viewer
set -eu
HOST=${1:?"usage: viewer_pull.sh HOST [HERE]"}
HERE=${2:-$HOME/hypso-viewer}
PORTAL=${PORTAL:-hypso_prod/hypso-portal}
COPY=${COPY:-demo_build/hypso-viewer}
echo "$(date -u +%FT%TZ) updating the viewer on $HOST"
ssh "$HOST" "cd && $PORTAL/scripts/viewer_sync.sh $COPY"       # paths from the home folder there, or absolute
echo "$(date -u +%FT%TZ) pulling it to $HERE"
mkdir -p "$HERE"
rsync -a --delete --exclude '.*' --info=stats1 "$HOST:$COPY/" "$HERE/"
if [ -n "${IMAGE:-}" ]; then
    ENGINE=${ENGINE:-podman}
    TMP=$(mktemp)
    ssh "$HOST" cat "$PORTAL/scripts/viewer.Containerfile" > "$TMP"     # the Containerfile of the same portal
    "$ENGINE" build -f "$TMP" -t hypso-viewer "$HERE"
    rm -f "$TMP"
    echo "built hypso-viewer; run: $ENGINE run -d --name hypso-viewer -p 8080:8080 hypso-viewer"
fi
echo "$(date -u +%FT%TZ) done: $HERE"
