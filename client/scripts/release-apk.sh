#!/usr/bin/env bash
# Build a versioned release APK into releases/android and releases/tv
#
#   ./scripts/release-apk.sh              # build current version
#   ./scripts/release-apk.sh bump         # bump patch, then build
#   ./scripts/release-apk.sh bump minor   # bump minor, then build
#   ./scripts/release-apk.sh bump 1.2.0   # set exact version, then build
#   ./scripts/release-apk.sh bump --no-build patch
#
# Phone + Android TV share one dual leanback APK; copies land in:
#   releases/android/MrDiv_Movie-<version>.apk
#   releases/tv/MrDiv_Movie-<version>-android-tv.apk

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

DO_BUILD=1
DO_BUMP=0
BUMP_MODE="patch"

while [[ $# -gt 0 ]]; do
  case "$1" in
    bump) DO_BUMP=1; shift ;;
    --no-build) DO_BUILD=0; shift ;;
    patch|minor|major)
      DO_BUMP=1
      BUMP_MODE="$1"
      shift
      ;;
    [0-9]*.[0-9]*.[0-9]*)
      DO_BUMP=1
      BUMP_MODE="$1"
      shift
      ;;
    *)
      echo "Unknown arg: $1" >&2
      exit 1
      ;;
  esac
done

if [[ "$DO_BUMP" -eq 1 ]]; then
  MODE="$BUMP_MODE" node <<'NODE'
const fs = require('fs');
const path = require('path');

const mode = process.env.MODE;
const root = process.cwd();

function parse(v) {
  const m = String(v).trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) throw new Error('Invalid version: ' + v);
  return { major: +m[1], minor: +m[2], patch: +m[3] };
}
function fmt(v) {
  return `${v.major}.${v.minor}.${v.patch}`;
}

const appPath = path.join(root, 'app.json');
const pkgPath = path.join(root, 'package.json');
const gradlePath = path.join(root, 'android/app/build.gradle');
const app = JSON.parse(fs.readFileSync(appPath, 'utf8'));
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const current = parse(app.expo?.version || pkg.version || '0.0.0');

let next;
if (/^\d+\.\d+\.\d+$/.test(mode)) next = parse(mode);
else if (mode === 'major') next = { major: current.major + 1, minor: 0, patch: 0 };
else if (mode === 'minor') next = { major: current.major, minor: current.minor + 1, patch: 0 };
else if (mode === 'patch') next = { major: current.major, minor: current.minor, patch: current.patch + 1 };
else throw new Error('Usage: patch | minor | major | x.y.z');

const version = fmt(next);
const prevCode = Number(app.expo?.android?.versionCode || 0);
const versionCode = Math.max(
  prevCode + 1,
  next.major * 10000 + next.minor * 100 + next.patch,
);

app.expo.version = version;
app.expo.android = app.expo.android || {};
app.expo.android.versionCode = versionCode;
pkg.version = version;
fs.writeFileSync(appPath, JSON.stringify(app, null, 2) + '\n');
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

if (fs.existsSync(gradlePath)) {
  let gradle = fs.readFileSync(gradlePath, 'utf8');
  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
  gradle = gradle.replace(/versionName\s+"[^"]+"/, `versionName "${version}"`);
  fs.writeFileSync(gradlePath, gradle);
}

console.log(`bumped ${fmt(current)} → ${version} (code ${versionCode})`);
NODE
fi

VERSION="$(node -e "console.log(require('./app.json').expo.version)")"
VERSION_CODE="$(node -e "console.log(require('./app.json').expo.android.versionCode)")"
echo "==> version $VERSION (code $VERSION_CODE)"

# Keep android/app/build.gradle in sync even without bump
if [[ -f android/app/build.gradle ]]; then
  perl -i -pe "s/versionCode\\s+\\d+/versionCode $VERSION_CODE/" android/app/build.gradle
  perl -i -pe "s/versionName\\s+\\\"[^\\\"]+\\\"/versionName \\\"$VERSION\\\"/" android/app/build.gradle
fi

if [[ "$DO_BUILD" -eq 0 ]]; then
  exit 0
fi

# Also patch nested Expo/RN composite plugin settings so AGP resolves when Google Maven is blocked.
node - <<'NODE'
const fs = require('fs');
const path = require('path');
const roots = [
  'node_modules/expo-modules-autolinking/android/expo-gradle-plugin/settings.gradle.kts',
  'node_modules/expo-modules-core/expo-module-gradle-plugin/settings.gradle.kts',
  'node_modules/expo-dev-launcher/expo-dev-launcher-gradle-plugin/settings.gradle.kts',
];
const mirrorBlock = `pluginManagement {
  repositories {
    maven { url = uri("https://maven.aliyun.com/repository/public") }
    maven { url = uri("https://maven.aliyun.com/repository/central") }
    maven { url = uri("https://maven.aliyun.com/repository/gradle-plugin") }
    maven {
      url = uri("https://maven.aliyun.com/repository/google")
      content {
        includeGroupByRegex("com\\\\.android.*")
        includeGroupByRegex("androidx.*")
        includeGroupByRegex("com\\\\.google\\\\.android.*")
        includeGroupByRegex("com\\\\.google\\\\.testing.*")
        includeGroupByRegex("com\\\\.google\\\\.gms.*")
        includeGroupByRegex("com\\\\.google\\\\.firebase.*")
      }
    }
    mavenCentral()
    google()
    gradlePluginPortal()
  }
}`;
for (const rel of roots) {
  const file = path.join(process.cwd(), rel);
  if (!fs.existsSync(file)) continue;
  let text = fs.readFileSync(file, 'utf8');
  // Always rewrite so retries get the filtered google mirror.
  if (!text.includes('pluginManagement')) {
    console.log('[mirrors] skip (no pluginManagement)', rel);
    continue;
  }
  text = text.replace(/pluginManagement\s*\{[\s\S]*?\n\}/, mirrorBlock);
  fs.writeFileSync(file, text);
  console.log('[mirrors] patched', rel);
}
NODE

export JAVA_HOME="${JAVA_HOME:-$HOME/.local/jdk-17/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"

node scripts/patch-expo-video-ffmpeg.js
node <<'NODE'
const fs = require('fs');
const path = require('path');
const file = path.join(
  process.cwd(),
  'node_modules/@react-native-tapsell-mediation/tapsell/android/build.gradle',
);
if (fs.existsSync(file)) {
  const next = fs
    .readFileSync(file, 'utf8')
    .replace(/\n\s*maven \{\s*url 'https:\/\/maven\.tapsell\.ir'\s*\}/, '');
  fs.writeFileSync(file, next);
}
NODE
node scripts/sync-android-splash.cjs
printf 'sdk.dir=%s\n' "$ANDROID_HOME" > android/local.properties

VERSION="$(node -e "console.log(require('./app.json').expo.version)")"
VERSION_CODE="$(node -e "console.log(require('./app.json').expo.android.versionCode)")"
echo "==> version $VERSION (code $VERSION_CODE)"
perl -i -pe "s/versionCode\\s+\\d+/versionCode $VERSION_CODE/" android/app/build.gradle
perl -i -pe "s/versionName\\s+\\\"[^\\\"]+\\\"/versionName \\\"$VERSION\\\"/" android/app/build.gradle

(
  cd android
  ./gradlew assembleRelease --no-daemon \
    -I "$ROOT/scripts/gradle-iran-mirrors.init.gradle"
)

APK_SRC="android/app/build/outputs/apk/release/app-release.apk"
SERVER_ROOT="$(cd "$ROOT/../server" && pwd)"
RELEASES_DIR="$ROOT/releases"
DOWNLOADS_DIR="$SERVER_ROOT/host/downloads"
PUBLIC_DOWNLOADS="$ROOT/public/downloads"
DIST_DOWNLOADS="$SERVER_ROOT/host/dist/downloads"
mkdir -p "$RELEASES_DIR/android" "$RELEASES_DIR/tv" "$RELEASES_DIR/web" \
  "$DOWNLOADS_DIR" "$PUBLIC_DOWNLOADS" "$DIST_DOWNLOADS"
# One dual APK (phone + TV). Archive names carry version + versionCode + target.
APK_ANDROID="$RELEASES_DIR/android/MrDiv_Movie-${VERSION}-vc${VERSION_CODE}-phone.apk"
APK_TV="$RELEASES_DIR/tv/MrDiv_Movie-${VERSION}-vc${VERSION_CODE}-tv.apk"
APK_WEB="$DOWNLOADS_DIR/MrDiv_Movie-${VERSION}-vc${VERSION_CODE}.apk"
# Stable download names for the website (always overwritten).
APK_WEB_STABLE="$DOWNLOADS_DIR/MrDiv_Movie.apk"
APK_SITE_PHONE="$PUBLIC_DOWNLOADS/android.apk"
APK_SITE_TV="$PUBLIC_DOWNLOADS/android-tv.apk"
cp "$APK_SRC" "$APK_ANDROID"
cp "$APK_SRC" "$APK_TV"
cp "$APK_SRC" "$APK_WEB"
cp "$APK_SRC" "$APK_WEB_STABLE"
cp "$APK_SRC" "$APK_SITE_PHONE"
cp "$APK_SRC" "$APK_SITE_TV"
cp "$APK_SRC" "$DIST_DOWNLOADS/android.apk"
cp "$APK_SRC" "$DIST_DOWNLOADS/android-tv.apk"
cp "$APK_SRC" "$DOWNLOADS_DIR/android.apk"
cp "$APK_SRC" "$DOWNLOADS_DIR/android-tv.apk"
ls -lh "$APK_SRC" "$APK_ANDROID" "$APK_TV" "$APK_WEB" "$APK_WEB_STABLE" \
  "$APK_SITE_PHONE" "$APK_SITE_TV"

if command -v adb >/dev/null 2>&1 && adb devices 2>/dev/null | awk 'NR>1 && $2=="device"{found=1} END{exit !found}'; then
  adb devices -l
  adb install -r "$APK_SRC" || echo "adb install failed (signature or device); APK files are still in releases/"
  adb shell monkey -p com.dmovie.app -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 || true
  echo "INSTALLED $APK_ANDROID"
else
  echo "No adb device — APKs ready in releases/android and releases/tv"
fi
echo "ANDROID $APK_ANDROID"
echo "TV      $APK_TV"
