#!/usr/bin/env bash
# Runs inside the Packer build VM. Installs Docker + Evidentia and hardens the host.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

echo "==> Updating base OS"
apt-get update && apt-get -y upgrade

echo "==> Installing Docker Engine + Compose plugin"
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
  https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo $VERSION_CODENAME) stable" \
  > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable docker

echo "==> Installing Evidentia to /opt/evidentia"
mkdir -p /opt/evidentia
cp -a /tmp/evidentia/. /opt/evidentia/
chown -R evidentia:evidentia /opt/evidentia

echo "==> Pre-building images"
cd /opt/evidentia
docker compose -f docker-compose.yml -f docker-compose.prod.yml build || true

echo "==> Installing systemd units"
cp /opt/evidentia/infrastructure/systemd/evidentia.service /etc/systemd/system/
cp /opt/evidentia/infrastructure/systemd/evidentia-firstboot.service /etc/systemd/system/
cp /opt/evidentia/infrastructure/ova/firstboot/evidentia-firstboot.sh /opt/evidentia/
chmod +x /opt/evidentia/evidentia-firstboot.sh
systemctl daemon-reload
systemctl enable evidentia-firstboot.service
systemctl enable evidentia.service

echo "==> Hardening"
apt-get install -y ufw unattended-upgrades apparmor
ufw default deny incoming
ufw default allow outgoing
ufw allow 443/tcp
ufw allow 22/tcp           # remove post-setup if remote SSH is not required
ufw --force enable
systemctl enable unattended-upgrades
# Enforce key-only SSH (operators add their key via cloud-init/console).
sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config

echo "==> Cleaning build artifacts"
apt-get clean
rm -rf /tmp/evidentia /var/lib/apt/lists/*
echo "==> Provision complete"
