#!/bin/bash
# Runs as root on the machine that aws.mjs created. It installs the release beside it,
# or updates to it. The settings arrive as JSON on standard input.
set -euo pipefail
umask 022

# Update these pins together with their checksums. The next update installs them.
node_version=24.24.0
node_sha256=dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937
caddy_version=2.11.9
caddy_sha512=0e85544340290a16ce4bfb76fe7d65e9de1bf3a6e67f5ccfff30b30d27ea4c73e078077b7bf3e58ae60b6b12e44327705287059c775bca5782e8ee85ea7edd75

here=$(cd "$(dirname "$0")/../.." && pwd)
address=$1
release=$2
data=/var/lib/tupa
backups=/var/backups/tupa
[[ $address =~ ^[a-z0-9.-]+$ && $release =~ ^[a-z0-9-]+$ ]] || exit 2
say() { echo "[machine] $*"; }

fetch() { # url, checksum tool, checksum, folder, components to strip
  local file
  [ -d "$4" ] && return
  file=$(mktemp)
  curl -fsSL --retry 5 --retry-connrefused -o "$file" "$1"
  echo "$3  $file" | "$2" -c --quiet -
  rm -rf "$4.new"
  mkdir -p "$4.new"
  tar -xzf "$file" -C "$4.new" --no-same-owner --strip-components="$5"
  mv "$4.new" "$4"
  rm -f "$file"
}

say 'Installing Node.js and Caddy'
id tupa >/dev/null 2>&1 || useradd --system --home-dir $data --shell /usr/sbin/nologin tupa
id caddy >/dev/null 2>&1 || useradd --system --home-dir /var/lib/caddy --shell /usr/sbin/nologin caddy
install -d -m 755 /opt/tupa /opt/tupa/releases /etc/caddy /etc/caddy/site.d
install -d -m 700 -o tupa -g tupa $data $backups
install -d -m 700 -o caddy -g caddy /var/lib/caddy
install -d -m 700 /etc/tupa
fetch "https://nodejs.org/dist/v$node_version/node-v$node_version-linux-x64.tar.gz" \
  sha256sum $node_sha256 /opt/tupa/node-$node_version 1
fetch "https://github.com/caddyserver/caddy/releases/download/v$caddy_version/caddy_${caddy_version}_linux_amd64.tar.gz" \
  sha512sum $caddy_sha512 /opt/tupa/caddy-$caddy_version 0
ln -sfn /opt/tupa/node-$node_version /opt/tupa/node
ln -sfn /opt/tupa/caddy-$caddy_version /opt/tupa/caddy

# A small machine needs room for a moment of high use, such as reading text in a photo.
if [ -z "$(swapon --noheadings --show)" ] && [ ! -e /swapfile ]; then
  if { fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile &&
    swapon /swapfile; } >/dev/null 2>&1; then
    echo '/swapfile none swap sw 0 0' >>/etc/fstab
  else
    rm -f /swapfile
    say 'Continuing without swap space'
  fi
fi

# New settings replace old ones. A setting that is not sent keeps its value.
/opt/tupa/node/bin/node -e '
const { existsSync, readFileSync, renameSync, writeFileSync } = require("node:fs");
const saved = "/etc/tupa/settings.json";
const before = existsSync(saved) ? JSON.parse(readFileSync(saved, "utf8")) : {};
const settings = { ...before, ...JSON.parse(readFileSync(0, "utf8")) };
const quote = (value) => "\"" + value.replace(/["\\$`]/g, "\\$&") + "\"";
const write = (file, text) => {
  writeFileSync(file + ".new", text, { mode: 0o600 });
  renameSync(file + ".new", file);
};
write(saved, JSON.stringify(settings));
write("/etc/tupa/env", Object.entries(settings).map(([k, v]) => k + "=" + quote(v) + "\n").join(""));
'

cat >/etc/systemd/system/tupa.service <<'UNIT'
[Unit]
Description=Tupa
Wants=network-online.target
After=network-online.target

[Service]
User=tupa
Group=tupa
UMask=0077
EnvironmentFile=/etc/tupa/env
WorkingDirectory=/opt/tupa/current
ExecStart=/opt/tupa/node/bin/node server.mjs
Restart=always
RestartSec=3
NoNewPrivileges=yes
PrivateTmp=yes
ProtectHome=yes
ProtectSystem=strict
ReadWritePaths=/var/lib/tupa /var/backups/tupa

[Install]
WantedBy=multi-user.target
UNIT
cat >/etc/systemd/system/tupa-web.service <<'UNIT'
[Unit]
Description=HTTPS for Tupa
Wants=network-online.target
After=network-online.target

[Service]
User=caddy
Group=caddy
Environment=XDG_DATA_HOME=/var/lib/caddy XDG_CONFIG_HOME=/var/lib/caddy
ExecStart=/opt/tupa/caddy/caddy run --config /etc/caddy/Caddyfile
Restart=always
RestartSec=5
AmbientCapabilities=CAP_NET_BIND_SERVICE
NoNewPrivileges=yes
PrivateTmp=yes
ProtectHome=yes
ProtectSystem=strict
ReadWritePaths=/var/lib/caddy

[Install]
WantedBy=multi-user.target
UNIT
# Caddy keeps no access log by default, so no address of a page or file is written down.
cat >/etc/caddy/Caddyfile <<CADDY
{
  admin off
}
$address {
  encode zstd gzip
  import /etc/caddy/site.d/*.caddy
  reverse_proxy 127.0.0.1:8787
}
CADDY

say 'Starting Tupa'
folder=/opt/tupa/releases/$release
rm -rf "$folder.new"
mkdir "$folder.new"
cp -R "$here/." "$folder.new/"
chmod -R a+rX "$folder.new"
previous=$(readlink /opt/tupa/current || true)
rm -rf "$folder"
mv "$folder.new" "$folder"

start() {
  ln -sfn "$1" /opt/tupa/current
  systemctl restart tupa
  for _ in $(seq 90); do
    if curl -fsS -m 3 http://127.0.0.1:8787/health >/dev/null 2>&1; then return 0; fi
    if [ "$(systemctl show tupa -p NRestarts --value)" -ge 4 ]; then return 1; fi
    sleep 1
  done
  return 1
}
systemctl daemon-reload
systemctl enable --quiet tupa tupa-web
if ! start "$folder"; then
  say 'The new version did not start. Its last messages:'
  journalctl -u tupa -n 20 --no-pager -o cat || true
  if [ -n "$previous" ] && [ "$previous" != "$folder" ]; then
    if start "$previous"; then
      say 'The version before it is running again.'
    else
      say "The version before it does not start either. A copy of the data may be in $backups."
    fi
  fi
  exit 1
fi
systemctl restart tupa-web

# Keep the version before this one, and the two newest copies made before a change of the database.
for old in /opt/tupa/releases/*; do
  [ "$old" = "$folder" ] || [ "$old" = "$previous" ] || rm -rf "$old"
done
for old in /opt/tupa/node-* /opt/tupa/caddy-*; do
  [ "$old" = /opt/tupa/node-$node_version ] || [ "$old" = /opt/tupa/caddy-$caddy_version ] ||
    rm -rf "$old"
done
find $backups -mindepth 1 -maxdepth 1 -name 'pre-migration-*' -printf '%T@ %p\0' |
  sort -zrn | tail -zn +3 | cut -zd' ' -f2- | xargs -0r rm -rf
say 'Tupa is running'
