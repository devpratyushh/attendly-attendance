# Attendly Android app

The Android app uses React Native screens for teacher sign-in, the classroom overview, attendance capture and review, session history, and account settings. Class teachers also have Students, Classes, Subject assignments, and Biometrics pages. The app uses the existing Attendly API for access control and recognition.

On the sign-in screen, **Student portal** and **Admin portal** open the corresponding Attendly workspace inside the app. Use Back to return to the previous page. Close portal returns to teacher sign-in. Use the portal’s sign-out action before handing a shared device to someone else.

Camera and gallery captures, class rosters, and review decisions are stored in an encrypted SQLite database. Upload and confirmation can resume when the API becomes reachable. Session history supports classroom evidence and CSV export through Android’s share sheet.

## Local build

Use Node 22, JDK 17, Android SDK platform 36, Android build tools 36.0.0, and NDK 27.1.12297006. Configure `ANDROID_HOME` and `JAVA_HOME`. Run `npm ci` in this directory, then run `./gradlew :app:assembleRelease` from `android`. The generated Android project uses the development key in `~/.android/debug.keystore` by default; Android tooling generates it when needed.

Set `EXPO_PUBLIC_ATTENDLY_ORIGIN` before building to use a different Attendly API. The default is `https://attendly.devpratyush.cv`. Encrypted storage and camera capture require a native build.

## Verification

Run `npx expo export --platform android` to check Metro and Hermes bundling. On an Android device, verify both teacher roles, password changes, offline restart and reconnect, camera and gallery capture, panorama retakes, review and confirmation, session evidence, CSV export, and the management pages.

## Standalone student app

Build with `EXPO_PUBLIC_ATTENDLY_VARIANT=student` to produce the separate `app.attendly.student` application. The default teacher build keeps `app.attendly.mobile`. Sign the release artifacts with the existing production signing key before distribution.

Students sign in online once to sync confirmed attendance. The app stores the summary and session history in encrypted SQLite and makes it available offline for seven days after sign-in. Signing out clears saved attendance. Photo updates and account settings use the online portal. Both apps display device connectivity and server availability.

## iPhone builds

The same Expo app provides the teacher and student editions on iPhone. Keep the edition environment variable set during native project generation, bundling, and archiving. Generate each edition in its own checkout or remove the generated iOS project before switching editions.

- Teacher bundle ID is `app.attendly.mobile`. Run `EXPO_PUBLIC_ATTENDLY_VARIANT=teacher npx expo run:ios`.
- Student bundle ID is `app.attendly.student`. Run `EXPO_PUBLIC_ATTENDLY_VARIANT=student npx expo run:ios`.

Local builds need Xcode, CocoaPods, and an iOS simulator runtime or an iPhone. Use the native build so that encrypted SQLite is available. For distribution, register both bundle IDs with the Apple Developer team, create their App Store Connect records, and sign and upload both release builds to TestFlight. Verify sign-in, student history after an offline restart, and teacher camera and capture recovery on an iPhone before sharing the builds.
