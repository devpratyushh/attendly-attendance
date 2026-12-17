# Attendly

College attendance management with role-based portals, face recognition, and persistent offline capture.

[Teacher mobile & offline](docs/teacher-mobile-and-offline.md) · [Production installation](#production-installation) · [User walkthrough](#user-walkthrough) · [Docker test setup](#test-with-docker) · [Local setup](#run-locally) · [Architecture](docs/architecture-and-offline.md)

Attendly helps teachers capture a classroom, review uncertain matches, and finalize attendance. Students can see their own confirmed records and submit enrollment photos; administrators and class teachers manage the school community.

> **Production address:** [attendly.devpratyush.cv](https://attendly.devpratyush.cv). Attendly runs on one Docker host behind a named Cloudflare Tunnel. Evaluate recognition on representative classroom data before operational use.

## Features

- Separate **Student**, **Teacher**, and **Administrator** sign-in pages and protected routes.
- Class teacher appointments, student accounts, classes, and subject assignments with server-side access checks.
- **Single Shot** attendance by default; **3-Shot Panorama** captures left, center, and right independently, with preview and individual retakes.
- One attendance record per student per session; overlapping images and retried uploads are deduplicated.
- Face quality checks, runner-up identity margins, global one-to-one assignment, unknown faces, and cross-frame consistency checks.
- Face overlays and a review screen focused on uncertain students. Missing detection never automatically means absence.
- **1–4 periods per session**, enforced in the interface, offline capture, and backend.
- Encrypted IndexedDB capture queue, restart recovery, retry backoff, and explicit synchronization states.
- Local image cleanup only after verified processing and finalization receipts.
- Student attendance summaries, subject trends, session history, and CSV exports for authorized teachers.
- Consent-based biometric enrollment, grouped approval queues, retake notes, and compact profiles using approved student photos.
- Installable React web app with phone icons, an Install action, mobile teacher navigation, device-first class/roster/history reads, and full production-shell precaching.
- Responsive layouts with teacher and student accent colors, page search, and a prominent attendance action.

## Stack

| Layer | Implementation |
| --- | --- |
| Frontend | React 19, Vite 8, React Router, Recharts, CSS |
| Backend | FastAPI, SQLAlchemy, SQLite |
| Recognition | InsightFace `buffalo_l`, ONNX Runtime CPU, OpenCV, SciPy |
| Device storage | IndexedDB, WebCrypto AES-GCM, service worker |
| Authentication | Revocable HttpOnly cookie sessions; salted password hashes |

## Architecture at a glance

### Current architecture and offline-first workflow

The browser safely preserves unfinished captures, while the FastAPI backend performs recognition and commits official attendance. Saving a photo offline is **not** the same as confirming attendance.

```mermaid
flowchart TB
    subgraph Browser["Teacher browser / PWA"]
        UI["React interface and camera"]
        IDB[("IndexedDB: encrypted frames, jobs and drafts")]
        SW["Service worker: offline shell and best-effort sync"]
        UI -->|"Save capture first"| IDB
        SW <--> IDB
    end
    subgraph Server["Current FastAPI application"]
        API["FastAPI: auth, attendance API and review"]
        ML["InsightFace + ONNX CPU: recognition"]
        DB[("SQLite: authoritative records")]
        Media[("Private files: enrollment and classroom images")]
        API <--> ML
        API <--> DB
        API <--> Media
    end
    UI <-->|"API requests and responses"| API
    SW -->|"Retry when supported"| API
```

1. A previously verified teacher takes a Single Shot or 3-Shot Panorama capture. Images are compressed, AES-GCM encrypted, and committed to IndexedDB before being reported as saved.
2. When online, the sync engine authenticates the teacher, creates or recovers a session using a stable request ID, uploads each image idempotently, and retrieves recognition evidence.
3. The teacher resolves uncertain students. FastAPI validates the complete register and commits the session. Local frames are removed **only after** the server confirms finalization and provides matching processing receipts.

The service worker caches the application shell, not private API responses or biometric images. Background Sync is browser-dependent, so reopening the app and foreground retries are important. **Recognition and finalization still require the server.**

### Production deployment

Attendly is running at [attendly.devpratyush.cv](https://attendly.devpratyush.cv) on a single Mac with Docker Desktop. Docker runs the three published Linux x64 images. Cloudflare serves public HTTPS, and the named tunnel connects over HTTP/2. Inside Docker, `cloudflared` forwards requests to Caddy at `http://web:80`. Caddy serves the React app and proxies the API and private media to FastAPI, which runs the recognition worker.

```mermaid
flowchart TB
    Clients["Browsers, installed PWA, and Android teacher app"]
    Edge["Cloudflare HTTPS · attendly.devpratyush.cv"]
    subgraph Host["Mac running Docker Desktop"]
        Tunnel["cloudflared · named tunnel"]
        Web["Caddy · React app and reverse proxy"]
        API["FastAPI · authentication, attendance, and recognition worker"]
        Data[("attendly_data · SQLite and private media")]
        Models["Read-only InsightFace ONNX weights"]
        Tunnel <-->|"HTTP to web:80"| Web
        Web <-->|"Private Docker network"| API
        API <--> Data
        API --> Models
    end
    Clients <-->|"HTTPS"| Edge
    Edge <-->|"HTTP/2 tunnel over outbound TCP"| Tunnel
```

SQLite and private media live in the `attendly_data` Docker volume. The model weights are mounted read-only from the host. The tunnel uses an outbound connection, and the stack publishes no ports on the Mac. See [production installation](#production-installation) for setup and host migration.

## Test with Docker

Run these commands in Bash or Git Bash on a machine with Docker Compose. On Windows, start Docker Desktop in Linux container mode.

```sh
mkdir -p ~/opensource
cd ~/opensource
git clone https://github.com/devpratyushh/attendly-attendance.git
cd attendly-attendance
cp deploy/test.env.example .env.test
docker compose --env-file .env.test -f compose.test.yaml up -d --wait
```

Open [http://localhost:8080](http://localhost:8080) and sign in through the **Administrator** portal. The sample username is `admin` and the sample password is `Attendly-Local-Test-Only-2026`. Use these credentials only in this localhost test stack with synthetic data. If port 8080 is occupied, change `ATTENDLY_TEST_PORT` in `.env.test`.

Compose pulls the pinned web and API images from the production release. The test stack binds to localhost, uses its own Docker volume, and starts without a domain, Cloudflare token, or model download. It supports testing sign-in and the web interface. To test face recognition, put your authorized model files under `.attendly-test-models/models/buffalo_l/` and set `ATTENDLY_TEST_PRELOAD_MODEL=1` before running Compose again.

Verify the stack at [http://localhost:8080/api/healthz](http://localhost:8080/api/healthz). To stop the stack and keep its test data, run:

```sh
docker compose --env-file .env.test -f compose.test.yaml stop
```

The shared deployment at [attendly.devpratyush.cv](https://attendly.devpratyush.cv) has its own private credentials. See [production installation](#production-installation) for the named tunnel and existing data.

## Run locally

### Prerequisites

- Python 3.9+ with `venv`; a C/C++ build toolchain may be needed for recognition dependencies.
- Node.js 22.12+ and npm.
- Internet access for dependency installation and the first recognition-model download.

The pinned backend dependencies reflect the current tested local environment. Linux/ARM deployment compatibility and resource usage still need verification.

### 1. Install dependencies

From the repository root:

```bash
python3 -m venv backend/venv
backend/venv/bin/python -m pip install --upgrade pip
backend/venv/bin/python -m pip install -r backend/requirements.txt
```

```bash
cd frontend
npm ci
cd ..
```

### 2. Configure the initial administrator

Set these variables **before the first backend startup**:

```bash
export ADMIN_USERNAME=admin
export ADMIN_PASSWORD='replace-this-with-a-unique-password'
```

They initialize a new database only; restarting does not overwrite an existing account. Without overrides, the development bootstrap is `admin` / `Admin@12345`. Replace the development credentials before exposing the application online. Environment variables must be exported explicitly; the launcher does not automatically load a `.env` file.

### 3. Start the application

```bash
./run.sh
```

Or start each service in its own terminal:

```bash
./run.sh backend
```

```bash
./run.sh frontend
```

| Service | Address |
| --- | --- |
| Frontend | http://localhost:3000 |
| Backend | http://localhost:8000 |
| API documentation | http://localhost:8000/docs |

Vite proxies `/api/*` and authenticated `/static/*` image requests to FastAPI. The first model initialization can take longer while weights download. Runtime directories and the database are created automatically; this repository contains no school database, enrolled faces, or classroom photos.

## Set up a college

1. Sign in at `/login/admin` and create teacher accounts.
2. Create classes. Appoint a class in-charge when creating a teacher account, or use **Classes → Edit class & in-charge** to appoint an existing teacher or change the appointment.
3. Create students with unique roll numbers and assign them to classes.
4. Connect each subject and class to a teacher under **Subject assignments**.
5. Students give consent and submit enrollment photos under **My biometrics**. Their class teacher or an administrator reviews submissions.
6. Teachers select an assigned subject, choose 1–4 periods, capture attendance, review exceptions, and confirm.
7. Students see attendance only after the server has committed the finalized session.

| Role | Access |
| --- | --- |
| Administrator | Staff/student accounts, classes, class teacher appointments, subject assignments, biometrics, recognition settings |
| Class teacher | Student management, biometric review, and subject assignments within their managed classes; attendance for their assigned subjects |
| Teacher | Capture, review, history, and export for assigned subjects |
| Student | Own confirmed attendance, own profile, biometric consent and submissions |

A class in-charge manages the classes they are appointed to. The same teacher can take attendance for assigned subjects in those classes and in other classes. Profile pictures use an approved front enrollment photo, or another approved angle if necessary. Pending/rejected photos are excluded; accounts without an available photo use initials.

## User walkthrough

These screenshots show the application UI with **synthetic demo accounts and attendance**. They contain no real student photos or school records. Recognition outcomes in the review screenshot are simulated examples, not measured accuracy results. Your dashboard figures and available navigation depend on your account and data.

### 1. Sign in to your portal

Select **Student** or **Teacher**, then use the credentials provided by your college. Administrators use **Administrator sign in**. Accounts are created by an administrator or an authorized class teacher.

![Teacher sign-in screen with portal selection and username/password fields](docs/images/01-sign-in.jpg)

### 2. Find your workspace

The teacher home brings assigned subjects and recent teaching activity together. Class teachers can open their management pages from the sidebar or Manage on a phone. Use the sidebar for management or the bottom-right **Take attendance** button to start a lecture. Regular teachers see their own teaching dashboard without class-management access.

![Class teacher dashboard with class metrics, enrollment readiness, and the Take attendance action](docs/images/02-teacher-dashboard.jpg)

### 3. Choose how to capture attendance

Open **Take attendance**, select your assigned subject/class, and choose **1–4 periods**. **Single Shot** is the default. Use the arrow beside the capture button for **3-Shot Panorama**, which guides you through left, center, and right captures. Preview the images and retake any unclear view before processing. The isolated screenshot below focuses on the capture controls.

![Capture options showing the four-period limit and Single Shot or 3-Shot Panorama menu](docs/images/03-capture-options.jpg)

Offline captures stay in the encrypted **On this device** queue. Keep the device's site data until synchronization and finalization finish; a local save is not official attendance.

### 4. Review exceptions, then confirm

Confident matches are already marked present. Check students labeled **Needs review**, use **Mark present** or **Mark absent**, and add a note when useful. A missing face alone does not prove absence. Use the bulk absence action only after checking the remaining students. The screenshot shows a review in progress; confirmation stays unavailable until every student has been resolved.

![Attendance review showing one confident match, two students needing review, and manual correction controls](docs/images/04-attendance-review.jpg)

After all decisions are resolved, select **Confirm attendance**. Treat the session as finalized only when the server confirms it; pending/offline reviews remain drafts. You can return through **Session history**.

### 5. Check attendance as a student

Under **My attendance**, students see their own finalized attendance rate, period totals, subject summaries, and class history. Open **Details** for a session, **My biometrics** to submit enrollment photos, or the account menu for **My profile**.

![Student portal with attendance rate, period totals, session count, and attendance charts](docs/images/05-student-portal.jpg)

## Routes

| Portal | Main paths |
| --- | --- |
| Sign in | `/login/student`, `/login/teacher`, `/login/admin` |
| Teacher | `/teacher/dashboard`, `/teacher/attendance`, `/teacher/history`, `/teacher/history/:sessionId` |
| Class management | `/teacher/students`, `/teacher/classes`, `/teacher/subjects`, `/teacher/biometrics` |
| Student | `/student/attendance`, `/student/attendance/:sessionId`, `/student/biometrics` |
| Administrator | `/admin/dashboard`, `/admin/accounts`, `/admin/classes`, `/admin/subjects`, `/admin/biometrics`, `/admin/settings` |

Refresh and browser Back/Forward preserve the current page. Sign-in returns users to an authorized requested path. Device job links refer to encrypted storage on that particular device and are not portable share links.

## Data, offline operation, and privacy

Official accounts, assignments, sessions, and attendance live in `backend/data/attendance.db`. Enrollment, pending submissions, and classroom media are stored in private subdirectories of `backend/data/`. All image delivery remains authenticated and scoped to the requesting account.

A previously verified teacher can capture against cached assignments while offline. Each frame is compressed, encrypted, and committed to IndexedDB before it is reported saved. Stable request IDs, transactional worker leases, and retry backoff prevent duplicate uploads. Local reviews remain drafts until the backend commits attendance.

Background synchronization depends on browser support. Reopening the app also checks its persistent queue. Browser eviction, cleared site data, and private browsing can affect storage; device encryption does not protect against malicious same-origin JavaScript.

Camera captures are not written to the public gallery. Local images are removed only after a matching confirmed server receipt acknowledges every frame. Confirmed server classroom media expires after 24 hours by default; unfinished sessions are retained for safe resolution. A browser cannot remove gallery originals imported by the user.

See [architecture, offline workflow, retention, and deployment notes](docs/architecture-and-offline.md) for the complete design and limitations.

## Configuration

| Environment variable | Purpose |
| --- | --- |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | Administrator bootstrap for a new database |
| `ATTENDLY_DATA_DIR` | Runtime database/media directory; defaults to `backend/data` |
| `ATTENDLY_PRELOAD_MODEL=0` | Skip model prewarming, useful for isolated access tests |
| `ATTENDLY_IMAGE_RETENTION_HOURS` | Confirmed classroom-media retention; default 24 hours |
| `ATTENDLY_SOURCE_CSV` | Optional legacy student import CSV path |
| `ATTENDLY_SOURCE_BIOMETRIC` | Optional legacy import enrollment-photo directory |
| `ATTENDLY_SOURCE_CLASSROOM` | Optional legacy classroom-image source directory |

Sample school data is not imported at startup. `backend/seed.py` is a legacy opt-in import utility; normal setup uses the administrator portal.

## Validation

Run from the repository root:

```bash
backend/venv/bin/python backend/test_access.py
backend/venv/bin/python backend/test_recognition.py
```

The access tests start an isolated server with a temporary database and test media. They do not modify the live school database. `backend/test_suite.py` is an older pre-authentication suite and is not the current regression entry point.

```bash
cd frontend
npm run build
npm run lint
node --test tests/*.test.js
```

With the development server running, open `/tests/offline.html` and select **Run isolated tests**. It uses a temporary IndexedDB database and simulated transport to check persistence, encryption, invalid period counts, retries, worker leases, storage failures, and commit-gated cleanup. `/tests/responsive.html` and the other fixture pages use synthetic data. These pages are excluded from the production build.

### Recognition evaluation

Use [the example manifest](backend/evaluation/example_manifest.json) to prepare separately labeled enrollment, calibration, and evaluation captures, including unknown people. The example references nonexistent files intentionally; it is not a benchmark dataset.

```bash
backend/venv/bin/python backend/evaluate_recognition.py --manifest /absolute/path/manifest.json --output /absolute/path/report.json
```

Cosine scores are not identity probabilities. Quality and consistency rules are heuristics, not general anti-spoof protection or guarantees of accuracy. Evaluate real classroom conditions and validate thresholds before relying on automatic matches. Model and dependency licenses must also be checked for the intended deployment.

## Project structure

```text
backend/
  main.py                  # API, attendance lifecycle, authenticated media
  auth.py                  # Authentication and access control
  administration.py        # Accounts, classes, teacher assignments
  models.py                # Database schema
  face_engine.py           # Model loading and detection
  recognition.py           # Assignment and cross-frame matching policy
  image_quality.py         # Face-quality checks
  retention.py             # Confirmed-session media cleanup
  evaluate_recognition.py  # Labeled-data evaluation
  evaluation/              # Synthetic manifest template
  test_access.py           # Isolated HTTP integration tests
  test_recognition.py      # Recognition regressions
frontend/
  src/views/               # Role-specific portals
  src/components/          # Capture, reviews, profiles, dashboards
  src/offline/             # Durable capture client and review helpers
  src/AppRoutes.jsx        # Protected page routes
  public/offline-core.js   # Encrypted IndexedDB storage
  public/sync-engine.js    # Restart-safe upload and confirmation retries
  public/sw.js             # Offline shell and supported Background Sync
  tests/                   # Unit tests and isolated browser fixtures
docs/                      # Architecture and deployment design
run.sh                     # Local development launcher
```

## Production installation

Attendly uses **one Compose file** to pull and start the API, web app, and Cloudflare connector from GitHub Container Registry. The current release targets x64 Linux containers. On Windows, use Docker Desktop with the WSL 2 backend and start Docker before installing. The host needs internet access for the image pull and outbound access to Cloudflare on port `7844`. [Production release](https://github.com/devpratyushh/attendly-attendance/releases/tag/attendly-production-20261201) · [Docker Desktop for Windows](https://docs.docker.com/desktop/setup/install/windows-install/)

The public hostname is **`attendly.devpratyush.cv`**. The hostname and named tunnel stay the same when you move the deployment. Docker stores the SQLite database and private media in the `attendly_data` volume. Keep the private configuration and data backup with the deployment.

### Cloudflare setup (once)

The existing `attendly` tunnel and published application route can be reused on a new host. If you need to recreate them, use **Networking → Tunnels** in Cloudflare, create a named tunnel, and add a **Published application** route for `attendly.devpratyush.cv`. Select service type **HTTP** and enter `web:80` so the origin is `http://web:80`. Visitors use HTTPS at the public hostname. Copy the connector token from the Docker setup command after `--token` and keep it private. [Cloudflare Tunnel setup](https://developers.cloudflare.com/tunnel/get-started/)

### First install with PowerShell

1. Download [Install-Attendly-Lab.ps1](https://github.com/devpratyushh/attendly-attendance/releases/download/attendly-tunnel-lab-20261125/Install-Attendly-Lab.ps1). In PowerShell, open the download folder and run:

   ```powershell
   .\Install-Attendly-Lab.ps1
   ```

   On Linux with PowerShell 7, run `pwsh -File ./Install-Attendly-Lab.ps1`.

2. Enter `attendly.devpratyush.cv` without `https://`, the existing tunnel token, and a new administrator password of at least 16 characters. The script creates an `attendly/` folder, prepares `.env`, installs the weights, pulls the images, and starts the stack. It removes the bootstrap password from `.env` after startup. To supply an authorized model archive, pass `-WeightsZip <path>` or put `buffalo_l.zip` beside the installer. The installer otherwise downloads the official research weights. Arrange licensing for routine institutional attendance. [InsightFace model licensing](https://github.com/deepinsight/insightface#license)

3. Open [the public health check](https://attendly.devpratyush.cv/api/healthz) and confirm it returns `{"status":"ok"}`. Then open [Attendly](https://attendly.devpratyush.cv) and sign in as `admin` with the password you chose. The [signed Android APK](https://github.com/devpratyushh/attendly-attendance/releases/download/attendly-production-20261201/Attendly-Android-production.apk) points to the same hostname and signs in with a teacher account.

### First install with Docker Compose

1. Download [attendly-compose.yaml](https://github.com/devpratyushh/attendly-attendance/releases/download/attendly-production-20261201/attendly-compose.yaml) and save it as `compose.yaml` in a private deployment folder.
2. Put the authorized `buffalo_l` ONNX files under `model-store/models/buffalo_l/` in that folder. The application needs the detection, recognition, and 3D landmark models.
3. Create a private `.env` beside `compose.yaml`. Fill in the token and a unique initial password of at least 16 characters.

   ```dotenv
   ATTENDLY_DOMAIN=attendly.devpratyush.cv
   ATTENDLY_MODEL_STORE=./model-store
   TUNNEL_TOKEN=
   ADMIN_PASSWORD=
   ```

4. Start the stack. Compose fetches the pinned images on the first run.

   ```sh
   docker compose up -d --wait --wait-timeout 240
   ```

5. Check the public health endpoint and sign in as `admin`. Remove `ADMIN_PASSWORD` from `.env` after the account exists, then run the same Compose command again. Keep `.env` on the host with restricted access.

### Restart or move to another host

- **Same host:** Run `docker compose up -d --wait --wait-timeout 240` from the deployment folder. Compose reuses the data volume and existing accounts.
- **New host:** Use the same Compose file, private `.env`, and model files. Restore the database and media before starting the new host. A fresh install would create its own database and admin account.

To migrate, create an empty `backup/` directory beside the Compose file on the old host. Stop the old stack, then copy its data:

```sh
docker compose stop
docker compose cp api:/var/lib/attendly/. ./backup/
```

Transfer the Compose file, `.env`, `model-store/`, and `backup/` to the new host using private storage. From the deployment folder on the new host, use a fresh data volume and run:

```sh
docker compose create api
docker compose cp ./backup/. api:/var/lib/attendly/
docker compose run --rm --no-deps --user root api chown -R 10001:10001 /var/lib/attendly
docker compose up -d --wait --wait-timeout 240
```

Verify sign-in and attendance history at the same HTTPS address. Keep the old host stopped while the new host serves the named tunnel, so requests reach one copy of the database. If the original deployment used Compose flags such as `--env-file`, `-f`, or `-p`, use the same flags when stopping and backing up that deployment.

### Check the tunnel

If the public URL fails, run `docker compose ps` and `docker compose logs --tail 40 tunnel`. Check that Cloudflare shows the connector as healthy and that the published route uses `http://web:80`. The live connector uses HTTP/2 over TCP after repeated QUIC timeouts. With the downloaded manifest saved as `compose.yaml`, this `compose.override.yaml` applies the same connector setting. Keep it with the Compose file when moving the host. [Cloudflare tunnel transport settings](https://developers.cloudflare.com/tunnel/reference/run-parameters/#protocol)

```yaml
services:
  tunnel:
    environment:
      TUNNEL_TRANSPORT_PROTOCOL: http2
```

Apply it with `docker compose up -d --no-deps tunnel` and retry the public health check. For a prebuilt ZIP with the container images, see [the Windows x64 bundle](https://github.com/devpratyushh/attendly-attendance/releases/tag/attendly-tunnel-lab-20261125).

## Repository contents

Only application source, design assets, synthetic fixtures, and documentation belong in Git. `.gitignore` excludes runtime school data, databases, credentials, dependencies, build output, and downloaded model weights. Keep backups of real attendance and biometric data outside the code repository.

### Student offboarding and attendance history

When a student leaves, remove their account in **People & accounts**. Choose
**Former students** and then **View record** to see their name, roll number,
departure date, former class, and the subjects assigned to that class when
they left. This includes subjects with no attendance sessions. Administrators
can read all former student records. Class teachers can read records in the
classes they manage.

Each attendance entry keeps its session, subject, periods, and recorded mark.
Session history and CSV exports show **No longer enrolled** separately from
the original present or absent mark. Former students no longer appear on
current rosters. Their login sessions and enrollment biometrics are removed,
and their roll numbers stay reserved.

Existing databases migrate on startup. An older archive without a saved
subject list still shows its recorded attendance. Records deleted before
archiving was introduced can only be recovered from a backup.

Run the migration and offboarding checks with
`backend/venv/bin/python backend/test_offboarding.py` and the HTTP tests with
`backend/venv/bin/python backend/test_access.py`.
