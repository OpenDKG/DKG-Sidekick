#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# One-line installer for DKG Sidekick on macOS and Linux:
#   curl -fsSL https://raw.githubusercontent.com/OpenDKG/DKG-Sidekick/main/scripts/install.sh | bash

set -euo pipefail

REPO="OpenDKG/DKG-Sidekick"
API_URL="https://api.github.com/repos/${REPO}/releases/latest"

echo "[DKG Sidekick] Checking latest release from ${REPO}..."
RELEASE_JSON="$(curl -fsSL -H 'User-Agent: dkg-sidekick-installer' "$API_URL")"
TAG="$(printf '%s' "$RELEASE_JSON" | grep -oE '"tag_name"[[:space:]]*:[[:space:]]*"[^"]+"' | head -n1 | cut -d'"' -f4)"

OS="$(uname -s)"
ARCH="$(uname -m)"

find_asset_url() {
  local pattern="$1"
  printf '%s' "$RELEASE_JSON" \
    | grep -oE '"browser_download_url"[[:space:]]*:[[:space:]]*"[^"]+"' \
    | cut -d'"' -f4 \
    | grep -E "$pattern" \
    | head -n1 || true
}

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

if [ "$OS" = "Darwin" ]; then
  if [ "$ARCH" = "arm64" ]; then
    URL="$(find_asset_url '(aarch64|arm64).*\.dmg$')"
  else
    URL="$(find_asset_url '(x64|x86_64).*\.dmg$')"
  fi
  [ -z "$URL" ] && URL="$(find_asset_url '\.dmg$')"
  if [ -z "$URL" ]; then
    echo "No macOS .dmg found yet for ${TAG}. Check https://github.com/${REPO}/releases/latest" >&2
    exit 1
  fi
  DMG_FILE="${TMP_DIR}/DKG-Sidekick.dmg"
  echo "[DKG Sidekick] Downloading ${TAG} for macOS (${ARCH})..."
  curl -fsSL "$URL" -o "$DMG_FILE"
  MOUNT_DIR="$(hdiutil attach -nobrowse -readonly "$DMG_FILE" | awk '/Volumes/ {print substr($0, index($0, "/Volumes"))}' | head -n1)"
  if [ -n "$MOUNT_DIR" ] && [ -d "${MOUNT_DIR}/DKG Sidekick.app" ]; then
    rm -rf "/Applications/DKG Sidekick.app"
    cp -R "${MOUNT_DIR}/DKG Sidekick.app" "/Applications/"
    hdiutil detach "$MOUNT_DIR" -quiet || true
    echo "[DKG Sidekick] Installed ${TAG} to /Applications/DKG Sidekick.app"
  else
    echo "[DKG Sidekick] Opening installer image..."
    open "$DMG_FILE"
  fi
elif [ "$OS" = "Linux" ]; then
  if command -v dpkg >/dev/null 2>&1 && command -v sudo >/dev/null 2>&1; then
    DEB_URL="$(find_asset_url '(amd64|x86_64).*\.deb$')"
    if [ -n "$DEB_URL" ]; then
      DEB_FILE="${TMP_DIR}/dkg-sidekick.deb"
      echo "[DKG Sidekick] Downloading ${TAG} (.deb)..."
      curl -fsSL "$DEB_URL" -o "$DEB_FILE"
      sudo dpkg -i "$DEB_FILE" || sudo apt-get install -f -y
      echo "[DKG Sidekick] Installed ${TAG} via .deb package."
      exit 0
    fi
  fi
  APPIMAGE_URL="$(find_asset_url '(amd64|x86_64).*\.AppImage$')"
  [ -z "$APPIMAGE_URL" ] && APPIMAGE_URL="$(find_asset_url '\.AppImage$')"
  if [ -z "$APPIMAGE_URL" ]; then
    echo "No Linux .deb or .AppImage found yet for ${TAG}. Check https://github.com/${REPO}/releases/latest" >&2
    exit 1
  fi
  INSTALL_DIR="${HOME}/.local/bin"
  mkdir -p "$INSTALL_DIR"
  DEST="${INSTALL_DIR}/dkg-sidekick.AppImage"
  echo "[DKG Sidekick] Downloading ${TAG} (.AppImage)..."
  curl -fsSL "$APPIMAGE_URL" -o "$DEST"
  chmod +x "$DEST"
  echo "[DKG Sidekick] Installed ${TAG} to ${DEST}"
  echo "Run: ${DEST}"
else
  echo "Unsupported OS: ${OS}. Download from https://github.com/${REPO}/releases/latest" >&2
  exit 1
fi
