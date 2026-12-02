#!/usr/bin/env bash
# Build the Android app from the current web code.
#   scripts/android.sh debug     debug-signed APK for testing on an emulator or phone
#   scripts/android.sh release   unsigned release APK; sign it with scripts/sign-apk.sh
set -euo pipefail
cd "$(dirname "$0")/.."

variant="${1:-debug}"
case "$variant" in debug) task=assembleDebug ;; release) task=assembleRelease ;; *) echo "usage: $0 debug|release" >&2; exit 2 ;; esac

# Capacitor 9 needs Java 21 or newer. If JAVA_HOME is unset or older (this Mac's shell
# defaults to 17), switch to Homebrew's openjdk@21 for this build only.
java_major() { sed -n 's/^JAVA_VERSION="\([0-9]*\).*/\1/p' "$1/release" 2>/dev/null; }
if [ "$(java_major "${JAVA_HOME:-/nonexistent}")" -lt 21 ] 2>/dev/null || [ -z "$(java_major "${JAVA_HOME:-/nonexistent}")" ]; then
  jdk21="$(brew --prefix openjdk@21 2>/dev/null)/libexec/openjdk.jdk/Contents/Home"
  [ -d "$jdk21" ] || { echo "Java 21 is required: brew install openjdk@21" >&2; exit 1; }
  export JAVA_HOME="$jdk21"
fi

npm run build
npx cap sync android
(cd android && ./gradlew -q "$task")
ls -1 android/app/build/outputs/apk/"$variant"/*.apk
