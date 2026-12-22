# Android app (Google Play)

The Android app is a Trusted Web Activity (TWA). It opens https://playboms.eu/ full-screen in the
phone's Chrome, so it has no game code of its own and every site deploy updates the app's content.
The project lives in [`android/`](../android).

## Build

Needs JDK 21 and the Android SDK (platform 36). From `android/`, in PowerShell:

```powershell
$env:JAVA_HOME = "$env:USERPROFILE\.jdks\jdk-21.0.13.1+2"
.\gradlew.bat assembleRelease bundleRelease
```

- `app/build/outputs/bundle/release/app-release.aab` is what you upload to Google Play.
- `app/build/outputs/apk/release/app-release.apk` installs directly on a phone.

The version comes from `<meta name="app-version">` in `index.html`: 1.4.4 becomes versionName
`1.4.4` and versionCode `10404`. Google Play rejects an upload whose versionCode it has already
seen, so bump the site version before building a new release.

## Check before release

A build that succeeds and is signed can still crash on launch, so open the APK on an emulator or phone:

```powershell
adb -s <serial> install -r app\build\outputs\apk\release\app-release.apk
adb -s <serial> logcat -d -s AndroidRuntime:E
```

Tap the icon between the two commands. The game should show, and the log should be empty. Do it once
with Chrome and once without (`adb -s <serial> shell pm disable-user --user 0 com.android.chrome`, then
`pm enable com.android.chrome`), because the two take different routes: Chrome loads the site itself,
the WebView fallback loads it inside the app. Use an emulator for the second one: disabling Chrome can
also change the default browser.

On the route without Chrome, also open Settings and go Back, once with the Back key
(`adb -s <serial> shell input keyevent 4`) and once with the back swipe. The dialog should close and the app stay open.

## Signing

The upload key is `%USERPROFILE%\.android-keys\boms-upload.jks`. Its password is in
`boms-upload.properties` in the same folder. Both stay outside the repo, so back them up. To build
from another machine, copy both files there or set `BOMS_SIGNING_PROPERTIES` to the properties
file. Without them the release build comes out unsigned.

## Full-screen depends on `.well-known/assetlinks.json`

Chrome hides its address bar only when https://playboms.eu/.well-known/assetlinks.json lists the
SHA-256 fingerprint of the key the installed app is signed with. Otherwise the app still works, but
shows a URL bar.

Google Play re-signs uploads with its own app signing key. After the first upload, copy the
**App signing key certificate** SHA-256 from Play Console › Test and release › App integrity, and
add it to `sha256_cert_fingerprints`. Keep the upload key's fingerprint as well, because a
sideloaded APK is signed with that one.

`_config.yml` tells GitHub Pages' Jekyll build to serve `.well-known/`, which it skips by default.
