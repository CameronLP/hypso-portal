#!/bin/sh
# Package HYPSO Viewer (the view-only copy of the portal) as a container image: the copy served by Caddy on port 8080.
#   scripts/viewer_container.sh [COPY] [IMAGE]
#   COPY   the copy (default ~/demo_build/hypso-viewer), made by python -m portal.demo OUT --view-only
#   IMAGE  the image's name (default localhost/hypso-viewer:YYYYMMDD, also tagged :latest)
# ENGINE=docker uses Docker instead of Podman. SAVE=FILE.tar also writes the image to an archive, to load elsewhere
# (podman load -i FILE.tar). Then: podman run -d --name hypso-viewer -p 8080:8080 IMAGE  and open http://localhost:8080/
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
COPY=$(cd "${1:-$HOME/demo_build/hypso-viewer}" && pwd)
IMAGE=${2:-localhost/hypso-viewer:$(date -u +%Y%m%d)}
ENGINE=${ENGINE:-podman}
command -v "$ENGINE" >/dev/null || { echo "$ENGINE is not installed (ENGINE=docker to use Docker)"; exit 1; }
[ -f "$COPY/catalog/captures.json" ] || { echo "$COPY is not a finished copy"; exit 1; }
grep -q 'name="hypso-view"' "$COPY/index.html" || { echo "$COPY is not a view-only copy (made without --view-only): not packaged"; exit 1; }

exec 9>"$COPY.lock"                       # not while viewer_sync.sh is changing it
flock -w 3600 9 || { echo "a sync has held $COPY for an hour: not packaged"; exit 1; }
if [ -n "$(find "$COPY" -name '.*' ! -path "$COPY" | head -1)" ]; then
    echo "hidden or half-written files in $COPY (e.g. .*.part): remove them first"; exit 1
fi
cd "$HERE/.."
"${PYTHON:-$HOME/hypso_prod/.venv/bin/python}" -c "
import sys; from pathlib import Path; from portal.build.demo import leaks
found = leaks(Path(sys.argv[1]))
sys.exit('private information in the copy, not packaged:\n' + '\n'.join(found) if found else 0)" "$COPY"

"$ENGINE" build -f "$HERE/viewer.Containerfile" -t "$IMAGE" -t "${IMAGE%:*}:latest" "$COPY"
if [ -n "${SAVE:-}" ]; then
    "$ENGINE" save -o "$SAVE" "$IMAGE"
    echo "saved to $SAVE"
fi
echo "built $IMAGE; run it with: $ENGINE run -d --name hypso-viewer -p 8080:8080 $IMAGE"
