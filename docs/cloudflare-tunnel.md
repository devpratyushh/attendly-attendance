# Host Attendly with Cloudflare Tunnel

One Docker Compose project runs the frontend, API, SQLite, face recognition, and the Cloudflare connector. The host keeps the database and media locally. Teachers and students use the same HTTPS hostname wherever the host is running. No inbound ports are required.

## Set up the hostname once

1. In Cloudflare, create a remotely managed tunnel under **Networking → Tunnels**. Copy its connector token.
2. Add a **Published application** route for the hostname you want, such as `attendly.example.edu`. Set the service to **HTTP** and the URL to **`web:80`** so the origin is `http://web:80`. Keep the incoming HTTP Host header unchanged. The connector reaches the Compose service by its name.
3. Use HTTPS at the Cloudflare edge. If the hostname can also receive plain HTTP, configure an HTTP-to-HTTPS redirect at the edge. Keep Cloudflare's default origin cache controls or bypass caching for `/api/*` and `/static/*` if you have custom cache rules.

[Cloudflare Tunnel setup](https://developers.cloudflare.com/tunnel/get-started/)

## Install from the registry with PowerShell

Download [Install-Attendly-Lab.ps1](https://github.com/devpratyushh/attendly-attendance/releases/download/attendly-tunnel-lab-20261125/Install-Attendly-Lab.ps1) from the GitHub release. With an x64 Linux-container Docker engine running, run:

```powershell
.\Install-Attendly-Lab.ps1
```

The script prompts for the published hostname, tunnel token, and first administrator password. It uses a nearby `buffalo_l.zip` or downloads and verifies the official InsightFace model pack. The official weights are available for non-commercial research. [InsightFace model licensing](https://github.com/deepinsight/insightface#license) It creates an `attendly` folder in the current directory, downloads the pinned Compose file, pulls the images, starts the project, and checks the public health endpoint. The first password is removed from the environment file after the application starts. Use `-InstallDirectory` to choose the folder or `-WeightsZip` to provide the archive path upfront. On Linux, run it with PowerShell 7 (`pwsh`).

## Start from the prebuilt ZIP

Use Docker with Linux containers and Compose. On Windows, run Docker Desktop with the WSL 2 backend. Use the x64 ZIP for an Intel or AMD PC. The host must be able to reach Cloudflare on outbound port 7844. [Docker Desktop for Windows](https://docs.docker.com/desktop/setup/install/windows-install/) · [Cloudflare Tunnel setup](https://developers.cloudflare.com/tunnel/get-started/)

1. Extract the ZIP. In that folder, copy `.env.example` to `.env` and edit it. In PowerShell, use `Copy-Item .env.example .env`. Set the public hostname, tunnel token, and a unique initial administrator password. Keep `.env` private.
2. Put your institution's authorized `buffalo_l` ONNX files directly in `model-store/models/buffalo_l/`. The folder must contain the detection, recognition, and 3D landmark models. [InsightFace model licensing](https://github.com/deepinsight/insightface#license)
3. Run these from the extracted folder:

   ```console
   docker image load -i images.tar.gz
   docker compose up -d --wait --wait-timeout 240
   docker compose logs --tail 40 tunnel
   ```

4. Once the tunnel appears healthy in Cloudflare, visit `https://<your-hostname>/api/healthz` and check for `{"status":"ok"}`. Open the site and sign in with the administrator credentials. Clear `ADMIN_PASSWORD` from `.env` and rerun `docker compose up -d --wait --wait-timeout 240` to remove the bootstrap password from the running service. Docker's waiting step checks local service startup. Cloudflare's dashboard and the public URL verify the external connection.

To resume after a shutdown, start Docker and rerun `docker compose up -d`. To stop the host while keeping its data, run `docker compose stop`.

## Move to another computer

Use one active host for a given tunnel and data set. Two simultaneous connectors can send requests to different copies of the SQLite database.

1. Create an empty folder named `backup` inside the extracted package on the old host. Stop the stack, then copy the database and media together:

   ```console
   docker compose stop
   docker compose cp api:/var/lib/attendly/. ./backup/
   ```

2. On the new host, extract the bundle for its CPU, load its images, and bring over the same `.env`, model folder, and private `backup` folder. With a fresh Attendly data volume, run:

   ```console
   docker compose create api
   docker compose cp ./backup/. api:/var/lib/attendly/
   docker compose run --rm --no-deps --user root api chown -R 10001:10001 /var/lib/attendly
   docker compose up -d --wait --wait-timeout 240
   ```

3. Verify sign-in and attendance history at the original HTTPS hostname. Keep the old host stopped while the new host is serving that hostname.

## Build or run from the repository

On macOS or Linux with Docker, Bash, gzip and zip, run `bash deploy/package-tunnel.sh` for x64, or `bash deploy/package-tunnel.sh linux/arm64` for ARM64. The ZIP appears under `dist/`. It contains the container images and Compose configuration. Credentials, model weights, and attendance data are supplied separately.

To build and run directly from source instead, copy `deploy/tunnel.env.example` to `.env.tunnel`, fill in the same settings, and run:

```console
docker compose --env-file .env.tunnel -f compose.yaml -f compose.tunnel.yaml up -d --build --wait --wait-timeout 240
```

Use the same `--env-file` and `-f` arguments for follow-up commands in the source checkout.
