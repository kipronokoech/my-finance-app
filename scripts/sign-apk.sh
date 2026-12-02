#!/usr/bin/env bash
# Sign the release APK with your own key. apksigner asks for the key's password.
# Run scripts/android.sh release first. The signed file goes to releases/ (git-ignored).
#   KEYSTORE=/path/to/key.jks scripts/sign-apk.sh     (default: ~/.android-keys/my-wallet-release.jks)
set -euo pipefail
cd "$(dirname "$0")/.."

keystore="${KEYSTORE:-$HOME/.android-keys/my-wallet-release.jks}"
alias="${KEY_ALIAS:-my-wallet}"
unsigned=android/app/build/outputs/apk/release/app-release-unsigned.apk
[ -f "$keystore" ] || { echo "No key at $keystore. Create one first (see README, 'Android app')." >&2; exit 1; }
[ -f "$unsigned" ] || { echo "No release build. Run: scripts/android.sh release" >&2; exit 1; }

sdk="${ANDROID_HOME:-$(sed -n 's/^sdk.dir=//p' android/local.properties 2>/dev/null)}"
tools="$(ls -d "$sdk"/build-tools/* | sort -V | tail -1)"
version="$(node -p "require('./package.json').version")"
out="releases/my-wallet-$version.apk"
mkdir -p releases

"$tools/zipalign" -f -p 4 "$unsigned" "releases/.aligned.apk"
"$tools/apksigner" sign --ks "$keystore" --ks-key-alias "$alias" --out "$out" "releases/.aligned.apk"
rm -f releases/.aligned.apk releases/*.idsig "$out.idsig"
"$tools/apksigner" verify --print-certs "$out" | head -2
shasum -a 256 "$out"
echo "Signed: $out"
