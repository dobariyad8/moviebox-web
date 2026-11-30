# MovieBox Native — Private Android & iOS Companion

This is the **first Android-focused Flutter development build** of MovieBox Native, using the existing backend and Supabase account. Nothing in this folder should be deployed to Cloudflare Pages; the existing website is unchanged.

## Current app source

- `lib/main.dart`: Home, Explore search, movie/series Details, season/episode selector, Continue Watching, **read-only Saved titles from your synced web watchlist**, email-password account login
- `lib/models.dart`: MovieBox catalog models and validated media URLs
- `lib/api.dart`: existing Render MovieBox API and Supabase progress table (with authenticated stream-source lookup)
- `lib/player.dart`: **embedded VLC** video, play/pause, 10-second skip, seeking, speed, audio and subtitles
- `test/models_test.dart`: security and title/episode parsing tests
- `tool/configure_android.py`: Android internet and non-HTTPS media settings after platform generation

`flutter_vlc_player` supports Android and iOS, but codecs/streams still depend on host, auth, codec support and DRM. The app deliberately **does not play** provider links requiring custom headers because the first native integration does not yet forward those headers into VLC. No proxy or DRM bypass is implemented.

## Get a private Android APK without installing Flutter

1. Go to the repository's **Actions** tab: https://github.com/dobariyad8/moviebox-web/actions/workflows/mobile-android.yml
2. Open **Build private MovieBox Android APK**, run it using **Run workflow** on the default branch, or use the existing triggered run.
3. Once the workflow finishes successfully, open its run page and download the artifact named `moviebox-android-private-debug-apk`.
4. Extract the artifact ZIP and copy `app-debug.apk` to your Android phone.
5. On Android, open the APK and approve **Install unknown apps** for the file manager/browser if prompted.
6. Open MovieBox and sign in with your existing **MovieBox Web email and password**.

The downloaded ZIP is a GitHub Actions artifact, **not** a Google Play app and **not** a link directly to an APK. This is a **debug-signed development APK**, not a release-signed distribution package. Its signing key may differ across builds, requiring uninstall/reinstall before installing an updated debug APK. Viewing progress is stored in the Supabase account, but app-local data can be lost on uninstall.

**Current verification:** App source and build workflow committed. Android compilation, artifact production, and playback must be verified by the successful Actions run and a real device; do not assume an installable artifact already exists.

## Build on Windows 11 locally (optional)

Install Flutter SDK, Git for Windows, Android Studio/Android SDK, and Java. Follow Flutter's official Windows Android setup: https://docs.flutter.dev/platform-integration/android/setup

In PowerShell from the repository root:

```powershell
cd mobile
flutter create --platforms=android --project-name=moviebox_mobile --org=com.moviebox.personal .
python tool/configure_android.py
flutter pub get
flutter doctor
flutter test
flutter analyze
flutter build apk --debug
```

The debug APK will appear at `mobile/build/app/outputs/flutter-apk/app-debug.apk`. For local device installation with USB debugging enabled: `flutter install`.

If a generated Flutter template test refers to a `MyApp` class, remove its generated `test/widget_test.dart`; the real app is `MovieBoxMobile`. The GitHub workflow already removes only this generated template test.

## iOS without owning a Mac

Flutter requires **macOS/Xcode to compile iOS**, but a macOS cloud runner can compile the same Dart app. Once Android VLC playback is working, the next steps are:

1. Generate the iOS platform shell on a cloud macOS runner (`flutter create --platforms=ios --project-name=moviebox_mobile --org=com.moviebox.personal .`).
2. Configure iOS minimum versions, VLC framework and App Transport Security *narrowly* to the trusted media hosts we actually need.
3. Produce an unsigned or developer-signed iOS build depending on the chosen installation method.
4. Install privately using supported Apple signing and device provisioning or a reputable sideloading workflow. Cloud compilation **does not by itself create an installable iPhone app**.

Free Apple ID provisioning generally has short-lived signing and renewal requirements; paid Apple Developer membership offers more practical private distribution options. We should not upload the app to the App Store without explicit permission.

### Optional unsigned iOS cloud build (only run when needed)

Use https://github.com/dobariyad8/moviebox-web/actions/workflows/mobile-ios-unsigned.yml → **Run workflow**. This uses a macOS GitHub-hosted runner, which may consume more CI minutes than the Android build. If the workflow passes, it uploads an artifact named `moviebox-ios-unsigned-needs-signing`. Extract the ZIP to get `MovieBox-unsigned.ipa`. **This is not an installable iOS app yet**; it must be signed for your Apple ID/device before installation.

For private iPhone sideloading from Windows, an option to evaluate is the official [AltStore for Windows instructions](https://faq.altstore.io/altstore-classic/how-to-install-altstore-windows). Free Apple ID installations normally require periodic seven-day refreshes; availability depends on your iOS version and Apple account setup. Do not enter Apple credentials into GitHub or send them in chat.

## Security, cost and scope

- Supabase uses an existing **publishable** key only. The server verifies the signed-in user's session before resolving provider sources.
- JWTs, passwords and signed playback links are not committed to GitHub or stored in the Continue Watching table.
- Only HTTP(S) media URLs are accepted, and embedded URL credentials are rejected.
- Android allows HTTP traffic for requested user-authorized streams; choose HTTPS where available.
- No paid media API or additional hosting has been added. Android build minutes/storage are subject to your GitHub account's limits.
- The VLC plugin and its native binaries have third-party license obligations that need review before distributing a release build.

## Work remaining

- [x] Flutter source and initial in-app VLC player committed.
- [x] Reuse MovieBox Render search, details, streams and Supabase login/progress.
- [x] Android debug APK GitHub Actions workflow and model tests committed.
- [ ] Android workflow succeeds and APK installs on your real phone.
- [ ] Verify playable sources with MP4/HLS and several codecs, test audio/subtitles and playback progress.
- [ ] Provide a stable release keystore through GitHub Actions secrets for upgradeable private Android builds.
- [x] Read existing Saved titles from the user's RLS-protected MovieBox Web backup without writing over the web autosync document.
- [ ] Add conflict-safe Save/Unsave editing in the native app (the initial Saved view is read-only).
- [x] Add an on-demand cloud macOS workflow that packages an **unsigned** iOS IPA; no Apple ID or signing secrets are stored in GitHub.
- [ ] Verify that unsigned iOS workflow compiles and set up private Apple signing/sideloading for an actual iPhone.
