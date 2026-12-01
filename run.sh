#!/usr/bin/env bash
# Quick launch script for the HYPSO-2 Interactive GUI
# Usage: ./run.sh [path_to_zip]

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ZIP="${1:-$HOME/Nedlastinger/koreanCalValES27_2026-10-09T02-30-54Z.zip}"

# Check for zip
if [ ! -f "$ZIP" ]; then
    echo "❌ ZIP not found: $ZIP"
    echo "Usage: $0 <path_to_hypso2_capture.zip>"
    exit 1
fi

# Detect Python command that has pip
PYTHON=""
for cmd in python3 python; do
    if command -v "$cmd" &> /dev/null; then
        PYTHON="$cmd"
        break
    fi
done

if [ -z "$PYTHON" ]; then
    echo "❌ No Python interpreter found. Install Python 3.10+ first."
    exit 1
fi

# Install dependencies if missing
echo "🔧 Checking dependencies …"
$PYTHON -m pip install -q -r "$SCRIPT_DIR/requirements-gui.txt" 2>/dev/null || {
    echo "⚠️  pip install failed. Trying with --user flag …"
    $PYTHON -m pip install -q --user -r "$SCRIPT_DIR/requirements-gui.txt"
}

# Prefer Wayland on GNOME, fall back to xcb
if [ "$XDG_SESSION_TYPE" = "wayland" ] || [ -n "$WAYLAND_DISPLAY" ]; then
    export QT_QPA_PLATFORM=wayland
    echo "🖥️  Wayland detected — using Qt Wayland backend"
fi

echo "🚀 Launching HYPSO-2 Analyzer"
echo "   Capture: $(basename "$ZIP")"
exec $PYTHON "$SCRIPT_DIR/src/hypso2_gui.py" "$ZIP"
