# FocusFlow — Android app

This folder is a complete Android Studio project (Java + WebView) that wraps the
existing FocusFlow web app. The web app is bundled inside the APK and runs fully
offline. No paid tools, APIs or services are used.

- **App name:** FocusFlow
- **Package name:** `com.suman.focusflow`
- **Minimum Android version:** Android 7.0 (API 24)
- **Target / compile SDK:** Android 14 (API 34)
- **Build tools:** Android SDK Build-Tools 34.0.0, JDK 17, Gradle 8.7, Android Gradle Plugin 8.5.2

## What is inside

```text
android/
├── settings.gradle.kts          Project settings
├── build.gradle.kts             Plugin versions (AGP 8.5.2)
├── gradle.properties            Gradle memory and Android settings
├── gradlew / gradlew.bat        Gradle wrapper scripts
├── gradle/wrapper/              Wrapper config (Gradle 8.7)
├── sync-web.sh                  Copies the web app into the Android assets
├── keystore.properties          Release signing settings (local only, not in git)
├── keystore/                    Release signing key (local only, not in git)
└── app/
    ├── build.gradle.kts         App module: signing, SDK versions, build types
    ├── proguard-rules.pro       Keep rules for the JavaScript bridge
    └── src/main/
        ├── AndroidManifest.xml  Permissions, activity, alarm receiver
        ├── assets/www/          Bundled copy of the web app
        │   ├── index.html
        │   ├── styles.css
        │   ├── favicon.svg
        │   ├── js/app.js
        │   └── assets/fonts/*.woff2
        ├── java/com/suman/focusflow/
        │   ├── MainActivity.java         WebView shell, asset server, back button
        │   ├── TimerBridge.java          JS bridge: window.FocusFlowAndroid
        │   ├── TimerStore.java           Alarm scheduling and completion logic
        │   ├── TimerAlarmReceiver.java   Alarm receiver
        │   ├── NotificationHelper.java   Channels and completion notification
        │   └── AppVisibility.java        Foreground/background tracking
        └── res/
            ├── drawable/                 Adaptive icon + notification icon
            ├── mipmap-*/                 Launcher icons (all densities)
            ├── raw/focusflow_chime.wav   Completion chime
            └── values/                   Name, colors, dark theme
```

## How the Android parts work

- **Offline WebView.** `MainActivity` serves the bundled files from
  `https://appassets.androidplatform.net/assets/www/` using
  `shouldInterceptRequest`. The app requests **no INTERNET permission**, so it
  cannot use the network at all. All fonts and assets are local.
- **No changes to app behaviour.** The same `index.html`, `styles.css` and
  `js/app.js` run inside the WebView. `js/app.js` has one small optional hook:
  when `window.FocusFlowAndroid` exists, it sends the timer state to Android
  after every save. In a normal browser that hook does nothing.
- **Reliable timer in the background.** The timer keeps a real end time, so the
  countdown stays accurate even when the app is paused. When the timer starts,
  Android also sets an exact alarm for the end time. If the app is not on
  screen, the alarm posts a notification with sound (or a silent notification
  when the in-app sound is muted). When you open the app again, the web app
  records the finished session exactly once.
- **Persistence.** Tasks, sessions, preferences and the timer state stay in the
  WebView `localStorage`, which is saved in the app's private data and survives
  closing, restarting and rotating the phone.
- **Rotation and screen sizes.** The activity handles rotation itself, so the
  page is not reloaded. The web app has responsive layouts for small and large
  phones; touch screens get larger tap areas (`@media (pointer: coarse)`).
- **Back navigation.** Back goes through the WebView history first (section
  links inside the page), then leaves the app.
- **Branding.** Adaptive launcher icon (Android 8+) with the lime FocusFlow
  mark, plus PNG icons for Android 7.x, a dark status/navigation bar, and the
  same dark + lime theme.

## Install the APK on a phone

The built APK is in this repository at:

- `dist/FocusFlow-1.0.0-release.apk` — release build, signed with the project's release key.
- `dist/FocusFlow-1.0.0-debug.apk` — debug build, signed with the debug key.

### Option A — copy the file (no computer tools needed)

1. Send the APK to your phone (for example by email, Google Drive, or a USB cable).
2. Open the APK with your phone's **Files** app.
3. Android asks to allow **Install unknown apps** for the app you opened it
   with. Turn the option on, then go back.
4. Tap **Install**. If Play Protect warns about an unknown app, choose
   **Install anyway**.
5. Open **FocusFlow** from the app list. On Android 13 and newer, allow
   notifications when Android asks, so completion alerts can show.

### Option B — install with ADB from a computer

1. On the phone, turn on **Developer options → USB debugging**.
2. Connect the phone by USB and run:

```bash
adb install -r dist/FocusFlow-1.0.0-release.apk
```

To switch between the debug and release build, uninstall the old one first
(`adb uninstall com.suman.focusflow`) because they use different signing keys.

## Build the APK again

### In Android Studio

1. Install **Android Studio** (free) and **JDK 17** (bundled with recent
   Android Studio).
2. Open the `android` folder in Android Studio.
3. Let Gradle sync download Android SDK 34 and Build-Tools 34.0.0 when asked.
4. Build with **Build → Build App Bundle(s) / APK(s) → Build APK(s)** for a
   debug APK, or use **Build → Generate Signed App Bundle / APK → APK** for a
   release APK (choose the existing key in `android/keystore/` or a new one).
5. The APK is written to `android/app/build/outputs/apk/`.

### From the command line

You need JDK 17 and Android SDK Platform 34 + Build-Tools 34.0.0. Point
`ANDROID_HOME` to your SDK, or create `android/local.properties` with
`sdk.dir=/path/to/Android/Sdk`.

```bash
cd android
./gradlew assembleDebug     # android/app/build/outputs/apk/debug/app-debug.apk
./gradlew assembleRelease   # android/app/build/outputs/apk/release/app-release.apk
```

### Release signing key

The release APK is signed with `android/keystore/focusflow-release.jks`. The
key and `android/keystore.properties` are local files and are **not** in git.
Keep a backup of them: Android only installs updates signed with the same key.

If you build on another computer without that key, create a new key:

```bash
keytool -genkeypair -keystore android/keystore/focusflow-release.jks \
  -alias focusflow -keyalg RSA -keysize 2048 -validity 10000
```

Then create `android/keystore.properties`:

```properties
storeFile=keystore/focusflow-release.jks
storePassword=YOUR_PASSWORD
keyAlias=focusflow
keyPassword=YOUR_PASSWORD
```

Without `keystore.properties`, the release build still works but is signed with
the debug key (installable for testing, not for store upload).

## After changing the web app

The Android app runs a copy of the web files in
`android/app/src/main/assets/www/`. After you edit `index.html`, `styles.css`,
`js/app.js` or the fonts in the repository root, refresh the copy and rebuild:

```bash
bash android/sync-web.sh
cd android && ./gradlew assembleRelease
```

Then copy the new APK from `android/app/build/outputs/apk/release/app-release.apk`
to `dist/FocusFlow-1.0.0-release.apk` if you keep the `dist` copy up to date.
