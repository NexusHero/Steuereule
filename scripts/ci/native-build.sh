#!/usr/bin/env bash
# Native compile check (ADR-0122): generates the native project from app.config.ts (continuous native generation)
# and compiles it without signing, so a config plugin, a native module or an SDK mismatch fails the pull request
# instead of the first store release. Usage: scripts/ci/native-build.sh ios|android
set -euo pipefail
platform="${1:?ios or android}"
cd "$(dirname "$0")/../../apps/mobile-web"
pnpm exec expo prebuild --platform "$platform" --no-install --clean

case "$platform" in
  android)
    cd android
    ./gradlew assembleDebug --no-daemon --stacktrace
    ;;
  ios)
    cd ios
    pod install
    workspace="$(find . -maxdepth 1 -name '*.xcworkspace' | head -n1)"
    scheme="$(basename "$workspace" .xcworkspace)"
    xcodebuild -workspace "$workspace" -scheme "$scheme" -configuration Debug -sdk iphonesimulator \
      -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build | tail -n 40
    exit "${PIPESTATUS[0]}"
    ;;
  *)
    echo "unknown platform $platform" >&2
    exit 2
    ;;
esac
