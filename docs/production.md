# Deploy the Attendly pilot

Use a Linux host with Docker Engine and Compose v2, a dedicated DNS hostname, and persistent storage. Start with a small group of teachers and benchmark concurrent classroom capture before widening access. The same HTTPS site serves the teacher, student and administrator portals. Teachers install the site from their browser, and previously prepared phones can save captures offline. The FastAPI host queues photos for recognition and commits attendance once the device reconnects and finalizes its review.

## Configure and start

1. Point the pilot hostname at the server and allow inbound TCP ports 80 and 443 to Caddy for automatic HTTPS. Keep the API on the private Compose network. Use a stable hostname from the first pilot because changing origins creates a separate browser store for installed apps and queued captures.
2. In the repository root, create a private environment file and set the actual hostname, an administrator username, and a unique bootstrap password between 16 and 200 characters.

   ```sh
   (umask 077; cp deploy/production.env.example .env.production)
   ```

3. Supply the authorized `buffalo_l` package at `$ATTENDLY_MODEL_STORE/models/buffalo_l/` and give the container's UID 10001 read access. The package must include the detection, recognition, and 3D landmark models. Startup validates that the package can load. InsightFace's public weights are licensed for non-commercial research. Arrange rights that cover the institution's use before enabling real attendance. [InsightFace license terms](https://github.com/deepinsight/insightface#license)
4. Build and start both services. The volume starts with a fresh database. To import an existing database, rehearse the restore below into an isolated project first and rotate any development administrator credentials before starting in production mode.

   ```sh
   docker compose --env-file .env.production up -d --build --wait
   docker compose --env-file .env.production ps
   ```

   After the first successful sign-in, remove `ADMIN_PASSWORD` from the env file and recreate the API container with the same data volume. Subsequent starts use the existing administrator account.

## Verify the release

- Open `/api/healthz` on the HTTPS hostname and confirm it reports `{"status":"ok"}`. In an unsigned browser, confirm that `/api/auth/me` and private photo URLs require login.
- Sign in as administrator, create synthetic teacher and student accounts, and verify that each role sees its own authorized workspace. Refresh a teacher deep link. Confirm a missing file in `/assets/` returns 404.
- On Android Chrome and iPhone Safari, sign in as a teacher, confirm the classes are available offline, and install to the home screen. With a synthetic roster and consented test material, take a photo in airplane mode, close and reopen the app, then reconnect. Confirm a single server session, review the result, finalize it, and check that the student's portal shows the record.
- Before live student enrollment, agree on consent, image and backup retention, and access with the institution. Check recognition quality on representative classes, practice restoring a backup, and configure operator alerts for errors, disk space and backup failures. Restrict the initial pilot to the institution's access perimeter and configure login throttling before wider Internet access.

For a local routing and sign-in smoke test with synthetic accounts, use `ATTENDLY_DOMAIN=localhost`, `ATTENDLY_BIND_ADDRESS=127.0.0.1`, and unused host ports. Set `ATTENDLY_PRELOAD_MODEL=0` and point the model store at an empty directory. Use a separate Compose project and env file for the smoke test. Caddy issues a local certificate. For scripted checks, trust its root explicitly with `curl --cacert`. Production mode requires the installed model package when an inference endpoint runs.

## Back up and restore

The `attendly_data` volume contains the SQLite database, account and attendance data, recognition settings, and all private media. Stop both services briefly for a consistent snapshot, and copy the whole directory. Keep the backup outside the repository on restricted storage and use encrypted off-host backups with an expiry policy.

```sh
umask 077
backup_dir=$(mktemp -d ../attendly-pilot-backup.XXXXXX)
docker compose --env-file .env.production stop web api
docker compose --env-file .env.production cp api:/var/lib/attendly/. "$backup_dir/"
docker compose --env-file .env.production up -d --no-build --wait
```

Restore into a fresh Compose project with isolated ports and a trusted recovery host. Copy the entire snapshot before starting the services. The following streams the snapshot into the new data volume and restores application ownership.

```sh
tar -C "$backup_dir" -cf - . | docker compose --env-file .env.recovery -p attendly-recovery \
  run --build --rm --no-deps -T --user root api sh -ec \
  'tar -xf - -C /var/lib/attendly && chown -R 10001:10001 /var/lib/attendly'
```

Start the recovery project and verify sign-in, attendance history, and authorized image access. For routine releases, keep the previous source revision and take a fresh backup before rebuilding. Retain the volume across deployments.

## When pilot load grows

The pilot uses one API process with SQLite, local media, and a single background recognition worker. SQLite holds accepted frames until the worker commits their results. A restart resumes unfinished jobs. With up to two outstanding photos, uploads can return a receipt immediately if recognition finishes within 1.5 seconds. With three or more outstanding photos, the client receives a job ID and checks for the result separately. Run one API process per data volume. Track recognition latency and memory during class changeover. For concurrent campus-wide workloads, move to PostgreSQL and private object storage with durable job claims and bounded CPU workers. The browser can continue using the same origin and offline queue.
