#!/usr/bin/env bash
# Build the API and web images on this PC and load them onto the NAS over SSH.
# The NAS has 2 GB RAM by default, which is tight for the frontend build.
#
# Usage: deploy/nas/ship.sh user@nas-address
# Needs: SSH enabled in DSM, and a NAS user allowed to run sudo docker.
# REMOTE_DIR: a NAS folder your user can write to
# (default /volume1/docker/riverlife/incoming).
set -euo pipefail

target=${1:?usage: ship.sh user@nas-address}
root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
cd "$root"

if [ -n "$(git status --porcelain -- apps)" ]; then
  echo "apps/ has uncommitted changes; commit first so the tag matches the code." >&2
  exit 1
fi
tag=$(git rev-parse --short=12 HEAD)

# No attestations, single platform: older Docker on Synology cannot load the newer multi-manifest layout.
build="docker build --platform linux/amd64 --provenance=false --sbom=false"
$build -t "riverlife-api:$tag" apps/api
$build -t "riverlife-web:$tag" -f apps/web/Dockerfile .

remote_dir=${REMOTE_DIR:-/volume1/docker/riverlife/incoming}
name="riverlife-images-$tag.tar.gz"
local_file="${TMPDIR:-/tmp}/$name"
archive="$remote_dir/$name"

echo "Saving images to $local_file..."
docker save --platform linux/amd64 "riverlife-api:$tag" "riverlife-web:$tag" | gzip > "$local_file"
gzip -t "$local_file"
sum=$(sha256sum "$local_file" | cut -d' ' -f1)
echo "Size: $(du -h "$local_file" | cut -f1)  sha256: $sum"

echo "Copying to $target:$archive..."
# Plain ssh + cat works even when SFTP/scp is turned off in DSM.
if ! ssh "$target" "cat > '$archive'" < "$local_file"; then
  echo "Copy failed (ssh exit code $?). Check the folder exists and $target can write to it." >&2
  exit 1
fi

echo "Checking the copy on the NAS..."
remote_sum=$(ssh "$target" "sha256sum '$archive'" 2>/dev/null | cut -d' ' -f1 || true)
if [ "$remote_sum" != "$sum" ]; then
  echo "Copy is incomplete or damaged (NAS sha256: ${remote_sum:-none}). Run ship.sh again." >&2
  exit 1
fi

echo "Loading images on the NAS (enter your NAS password if sudo asks)..."
# DSM keeps docker in /usr/local/bin, which sudo's PATH leaves out over ssh.
ssh -t "$target" "sudo /usr/local/bin/docker load -i '$archive' && rm '$archive'"
rm -f "$local_file"

echo
echo "Loaded tag: $tag"
echo "On the NAS: set RIVERLIFE_TAG=$tag in .env, then: sudo docker compose up -d"
