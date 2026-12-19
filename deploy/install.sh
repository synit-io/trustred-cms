#!/bin/bash
# TrustRed CMS. For one fresh Ubuntu 24.04 x86-64 server only.
set -euo pipefail
fail() { echo "TrustRed: $1" >&2; exit 1; }
[[ $EUID -eq 0 ]] || fail 'Run as root.'
# shellcheck source=/dev/null
source /etc/os-release
[[ $ID == ubuntu && $VERSION_ID == 24.04 && $(uname -m) == x86_64 ]] ||
  fail 'Use Ubuntu 24.04 LTS on x86-64.'
site=/opt/trustred-cms
[[ ! -e $site && ! -L $site ]] || fail 'This installation already exists. No files replaced.'
listeners=$(ss -H -ltn '( sport = :80 or sport = :443 )')
if [[ -n $listeners ]]; then
  fail 'Another website already uses port 80 or 443. Use a fresh server.'
fi
if ! command -v docker >/dev/null; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get -o Acquire::Retries=3 update
  apt-get -o Acquire::Retries=3 install -y docker.io docker-compose-v2 openssl
  systemctl enable --now docker
fi
docker compose version >/dev/null || fail 'Install Docker Compose v2 first.'
docker info >/dev/null || fail 'Start Docker first.'
command -v openssl >/dev/null || fail 'Install OpenSSL first.'
existing=$(docker ps -aq --filter label=com.docker.compose.project=trustred-cms)
[[ -z $existing ]] || fail 'A TrustRed Compose project already exists.'
umask 077
mkdir -m 700 "$site"
cd "$site"
install -d -o 1001 -g 1001 -m 750 data media
mkdir certificates caddy-config
secret=$(openssl rand -hex 32)
[[ ${#secret} == 64 ]] || fail 'Could not create the application secret.'
cat > .env <<ENV
TRUSTRED_IMAGE=@@IMAGE@@
SITE_HOST=@@DOMAIN@@
SITE_TIMEZONE=@@ZONE@@
SETUP_TOKEN_SHA256=@@HASH@@
PAYLOAD_SECRET=$secret
ENV
unset secret
cat > docker-compose.yml <<'COMPOSE'
@@COMPOSE@@
COMPOSE
docker compose config --quiet
docker compose pull
docker compose up -d --wait --wait-timeout 240
echo 'TrustRed is running. Once DNS and HTTPS are ready, open https://@@DOMAIN@@/setup'
