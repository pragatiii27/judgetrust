#!/usr/bin/env bash
# One-time server setup for Ubuntu 22.04/24.04 (Oracle Cloud free tier, AWS, DigitalOcean, Hetzner...).
#   git clone <your repo> judgetrust && cd judgetrust/deploy && sudo bash setup.sh
# Installs Docker, opens ports 22/80/443, creates .env, builds and starts JudgeTrust.
set -euo pipefail
cd "$(dirname "$0")"
# Copies made on Windows can lose the executable bit or gain CRLF line endings. Fix both.
sed -i 's/\r$//' jt setup.sh backup-loop.sh Caddyfile .env.example docker-compose.prod.yml
chmod +x jt setup.sh backup-loop.sh
[ "$(id -u)" -eq 0 ] || { echo "Run with sudo: sudo ./setup.sh" >&2; exit 1; }
. /etc/os-release
[ "${ID:-}" = "ubuntu" ] || echo "WARNING: tested on Ubuntu; ${PRETTY_NAME:-this OS} may need manual Docker setup."

echo "== Installing Docker"
if ! command -v docker >/dev/null; then
  apt-get update -y
  apt-get install -y docker.io docker-compose-v2 || apt-get install -y docker.io docker-compose-plugin
  systemctl enable --now docker
fi
docker compose version >/dev/null || { echo "Docker Compose v2 is missing." >&2; exit 1; }
[ -n "${SUDO_USER:-}" ] && usermod -aG docker "$SUDO_USER" || true

echo "== Opening ports 22, 80, 443"
if command -v ufw >/dev/null; then
  ufw allow 22/tcp; ufw allow 80/tcp; ufw allow 443/tcp; ufw allow 443/udp; ufw --force enable
fi
# Oracle's Ubuntu images ship iptables rules that reject everything but SSH. Open 80/443 there too.
if [ -f /etc/iptables/rules.v4 ] && grep -q REJECT /etc/iptables/rules.v4; then
  for p in 80 443; do
    iptables -C INPUT -p tcp --dport $p -m state --state NEW -j ACCEPT 2>/dev/null ||
      iptables -I INPUT 5 -p tcp --dport $p -m state --state NEW -j ACCEPT
  done
  command -v netfilter-persistent >/dev/null && netfilter-persistent save || iptables-save > /etc/iptables/rules.v4
  echo "   (Oracle Cloud: also add ingress rules for TCP 80 and 443 in the VCN security list.)"
fi

if [ ! -f .env ]; then
  cp .env.example .env
  ip=$(curl -fs4 https://api.ipify.org || true)
  read -rp "Domain for JudgeTrust [${ip:+${ip//./-}.sslip.io}]: " domain
  domain=${domain:-${ip//./-}.sslip.io}
  read -rp "Email for Let's Encrypt notices: " email
  sed -i "s#^DOMAIN=.*#DOMAIN=$domain#; s#^ACME_EMAIL=.*#ACME_EMAIL=$email#" .env
  chmod 600 .env
fi

echo "== Building and starting (first build takes a few minutes)"
sudo -u "${SUDO_USER:-root}" ./jt up || ./jt up
cat <<'NEXT'

Next:
  1. Download a model (only you decide which):   ./jt pull-model qwen2.5:3b
  2. Create your account: open https://<your domain>/signup (the first sign-up becomes yours; then it closes)
     or from here:                               ./jt create-admin you@example.com "Your Name"
  3. Check everything:                           ./jt status
NEXT
