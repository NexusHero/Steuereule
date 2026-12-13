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
    # Expo regenerates gradle.properties with a 2 GiB heap, which D8 exhausts in mergeExtDexDebug.
    # Limit concurrent workers while leaving room for the Kotlin daemon and the runner OS.
    if ! ./gradlew assembleDebug --no-daemon --max-workers=2 \
      '-Dorg.gradle.jvmargs=-Xmx4g -XX:MaxMetaspaceSize=512m -Dfile.encoding=UTF-8' \
      --stacktrace --info > "${RUNNER_TEMP:-/tmp}/gradle.log" 2>&1; then
      grep -m 5 -E 'OutOfMemoryError|Java heap space' "${RUNNER_TEMP:-/tmp}/gradle.log" || true
      grep -E 'Resource missing|Could not (GET|HEAD|resolve)|Failed to get resource|status code|SSL|Connection|Connect to|timed out|Repository .* is disabled' "${RUNNER_TEMP:-/tmp}/gradle.log" | head -n 60 || true
      grep -A 30 'What went wrong' "${RUNNER_TEMP:-/tmp}/gradle.log" | head -n 80 || true
      exit 1
    fi
    tail -n 5 "${RUNNER_TEMP:-/tmp}/gradle.log"
    ;;
  ios)
    cd ios
    # The CDN can return HTTP 200 with an empty versions index. On lookup failures,
    # use the same public specs from GitHub in an isolated CocoaPods home.
    pod_tmp="$(mktemp -d)"
    trap 'rm -rf "$pod_tmp"' EXIT
    if ! pod install 2>&1 | tee "$pod_tmp/install.log"; then
      if ! grep -Eq 'Unable to add a source with url .https://cdn[.]cocoapods[.]org/|Unable to find a specification for' "$pod_tmp/install.log"; then
        exit 1
      fi
      echo "Retrying with the official CocoaPods Specs git repository"
      export CP_HOME_DIR="$pod_tmp/cocoapods"
      specs=https://github.com/CocoaPods/Specs.git
      git clone --depth 1 --quiet "$specs" "$CP_HOME_DIR/repos/master"
      # Only the disposable Expo-generated Podfile is changed.
      { echo "source '$specs'"; cat Podfile; } > Podfile.retry
      mv Podfile.retry Podfile
      pod install
    fi
    workspace="$(find . -maxdepth 1 -name '*.xcworkspace' | head -n1)"
    scheme="$(basename "$workspace" .xcworkspace)"
    xcodebuild -workspace "$workspace" -scheme "$scheme" -configuration Debug -sdk iphonesimulator \
      -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO -quiet build
    ;;
  *)
    echo "unknown platform $platform" >&2
    exit 2
    ;;
esac
