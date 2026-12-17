#!/usr/bin/env bash
set -euo pipefail

platform=${1:-linux/amd64}
case "$platform" in
    linux/amd64|linux/arm64) ;;
    *) echo 'Choose linux/amd64 or linux/arm64.' >&2; exit 2 ;;
esac

cd "$(dirname "$0")/.."
package="attendly-tunnel-${platform#linux/}"
destination="$PWD/dist/$package.zip"
mkdir -p dist
staging=$(mktemp -d)
trap 'rm -rf "$staging"' EXIT
bundle="$staging/$package"
mkdir "$bundle"

api_image="attendly-local/api:tunnel-${platform#linux/}"
web_image="attendly-local/web:tunnel-${platform#linux/}"
tunnel_image="attendly-local/cloudflared:tunnel-${platform#linux/}"
cloudflare_source=$(awk '$1 == "image:" { print $2 }' compose.tunnel.yaml)
docker build --platform "$platform" --target api -t "$api_image" .
docker build --platform "$platform" --target web -t "$web_image" .
docker pull --platform "$platform" "$cloudflare_source"
docker tag "$cloudflare_source" "$tunnel_image"

cat > "$staging/images.yaml" <<OVERRIDE
services:
  api:
    build: !reset null
    image: $api_image
    pull_policy: never
    platform: $platform
  web:
    build: !reset null
    image: $web_image
    pull_policy: never
    platform: $platform
  tunnel:
    image: $tunnel_image
    pull_policy: never
    platform: $platform
OVERRIDE

# Flatten the release into one Compose file without embedding host paths or values.
docker compose --env-file deploy/tunnel.env.example -f compose.yaml -f compose.tunnel.yaml \
    -f "$staging/images.yaml" config --no-interpolate --no-path-resolution --no-normalize \
    > "$bundle/compose.yaml"
cp deploy/tunnel.env.example "$bundle/.env.example"
cp docs/cloudflare-tunnel.md "$bundle/README.md"
mkdir -p "$bundle/model-store/models/buffalo_l"
docker image save --platform "$platform" "$api_image" "$web_image" "$tunnel_image" | gzip > "$bundle/images.tar.gz"
(cd "$staging" && zip -q -r -0 "$package.zip" "$package")
mv "$staging/$package.zip" "$destination"
printf '%s\n' "$destination"
