# Teacher mobile and offline

The teacher workspace uses the existing React application. Its production service worker installs the complete application shell, including lazy-loaded views, before reporting offline availability. The Vite development server does not register this production service worker.

## Install on a phone

Deploy the production build over HTTPS with the FastAPI routes available on the same origin. Sign in as a teacher while connected and wait for **Available offline**, then select **Install**. Where supported, this opens the browser’s installation prompt. Otherwise the button explains how to use the browser’s **Install app** or **Add to Home screen** action. On iPhone/iPad, open the site in Safari and use Share → Add to Home Screen. Installed standalone windows hide the Install button.

The manifest includes 192px and 512px PNG icons, a maskable Android icon, an Apple touch icon and shortcuts to capture and history. The app opens the correct home page for the signed-in account. Its manifest identity remains stable across updates.

Installation adds the React application to the home screen. Photos and drafts stay in encrypted browser storage on that device; installing does not move them to a native database. On platforms with separate storage for home-screen apps, sign in inside the installed app and wait for its own **Available offline** status before disconnecting.

Browser installation references: [web app manifest](https://web.dev/learn/pwa/web-app-manifest), [installation prompt](https://web.dev/learn/pwa/installation-prompt/).

## Device-first behavior

- Teachers, including class teachers, land on the teaching dashboard. Phone navigation exposes Home, Capture, History, and a Manage sheet for class teachers.
- Assignments, sanitized rosters, session lists and previously opened session details are encrypted in IndexedDB. Reads render locally before background network refreshes. All assigned rosters are provisioned while online.
- The capture queue stores AES-GCM-encrypted images, draft reviews and stable request IDs. Captures survive page/browser restart. A local save is acknowledged only after the storage transaction completes.
- Foreground retries run throughout the teacher workspace and on reconnect/focus. Supported browsers also provide best-effort Background Sync. Reopen the app to resume when background execution is unavailable.
- Recognition runs on FastAPI. An unprocessed offline capture cannot show new matches. Saved analysis can be reviewed offline; attendance becomes official only after a verified server receipt. Images are deleted locally only after receipt verification.
- Previously verified offline teacher identity retains the existing 12-hour validity window. First sign-in and reauthentication need the backend. Local device data is scoped by account; authorization failures clear the corresponding cached resource.
- The status card reports cached classes, pending captures and full-shell readiness. Browser storage eviction and cleared site data can remove local data. IndexedDB is browser/device-local storage.

## Run and verify

```sh
cd frontend
npm ci
npm run lint
node --test tests/*.test.js
npx playwright install chromium
npm run test:offline-launch
```

The production regression starts an isolated static server, provisions synthetic teacher data through simulated HTTP, closes Chromium, then relaunches the same profile with networking disabled. It checks browser manifest/installability validation, icon sizes and offline caching, install prompt handling and dismissal, installed-state hiding, precached unvisited chunks, exclusion of private API responses, second-class capture, deep-link reload, saved-job recovery, cached history, and no horizontal overflow at 320, 390, 768 and 1440 pixels. It never touches the school database. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to use an existing Chromium installation and `ATTENDLY_SCREENSHOT` to save the synthetic mobile screenshot.

For storage and sync regressions, start Vite, open `/tests/offline.html`, and run the isolated browser suite. Those tests use their own temporary database and simulated transport.

Use `npm run build` and `npm run preview` for manual production-shell checks. A previously provisioned teacher can close/reopen the browser, refresh an attendance deep link and recover a saved capture without network access. A first-ever visit still needs a connection to download the application. Camera access requires HTTPS or localhost.

Validated during implementation: production build, clean lint, 13 unit tests, 11 isolated browser tests, and the production offline restart regression. Recognition accuracy and mobile hardware camera behavior need separate real-device testing.
