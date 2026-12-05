#!/usr/bin/env bash
# One-time (re-runnable) setup of NOVI staging on the shared server (D-50). Run as root ON the
# server from a copy of this folder:
#   STAGING_HOST=novi-staging.dafeapp.com bash setup-server.sh [ci_deploy_key.pub]
# Prerequisites (images, loaded by the operator — the Odoo image never goes to a registry, D-21):
#   novi/odoo20:stock   and   a first gateway image (GATEWAY_IMAGE, default novi/gateway:bootstrap)
# What it does, touching nothing outside NOVI's own user, folder, compose project and one script:
#   - user "novi" (docker group, no sudo) whose only SSH key runs /usr/local/bin/novi-staging-deploy
#   - /opt/novi-staging: compose file, .env and odoo.conf with generated secrets, tenant registry
#   - first run: creates the staging database (pilot apps + demo data), gives every user a random
#     password (demo data ships admin/admin, demo/demo…), writes them to credentials.txt (root only)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
HOST="${STAGING_HOST:-novi-staging.dafeapp.com}"
DIR=/opt/novi-staging
DB=novi_staging
MODULES="sale_management,crm,account_accountant,stock,hr,hr_holidays,hr_attendance,hr_expense,auth_totp,api_doc"
[ "$(id -u)" = 0 ] || { echo "run as root" >&2; exit 1; }
docker network inspect odoo-network >/dev/null || { echo "Traefik's odoo-network is missing" >&2; exit 1; }
docker image inspect novi/odoo20:stock >/dev/null || { echo "load novi/odoo20:stock first" >&2; exit 1; }
rand() { openssl rand -hex 24; }

echo "==> user novi"
id novi >/dev/null 2>&1 || useradd --create-home --shell /bin/bash novi
usermod -aG docker novi
install -d -o novi -g novi -m 750 "$DIR"
install -o root -g root -m 755 "$here/deploy.sh" /usr/local/bin/novi-staging-deploy
install -o novi -g novi -m 640 "$here/compose.yml" "$DIR/compose.yml"

if [ -n "${1:-}" ]; then
  key="$(cat "$1")"
  case "$key" in ssh-ed25519\ *) ;; *) echo "stdin is not an ed25519 public key" >&2; exit 1 ;; esac
  install -d -o novi -g novi -m 700 /home/novi/.ssh
  # the CI key may only deploy: no shell, no forwarding
  printf 'command="/usr/local/bin/novi-staging-deploy",restrict %s\n' "$key" > /home/novi/.ssh/authorized_keys
  chown novi:novi /home/novi/.ssh/authorized_keys && chmod 600 /home/novi/.ssh/authorized_keys
fi

echo "==> configuration"
if [ ! -f "$DIR/.env" ]; then
  subnet=$(docker network inspect odoo-network --format '{{(index .IPAM.Config 0).Subnet}}')
  umask 077
  cat > "$DIR/.env" <<EOF
STAGING_HOST=$HOST
ODOO_IMAGE=novi/odoo20:stock
GATEWAY_IMAGE=${GATEWAY_IMAGE:-novi/gateway:bootstrap}
DB_PASSWORD=$(rand)
PLATFORM_SECRET=$(openssl rand -base64 32)
TRUST_PROXY=$subnet
EOF
  chown novi:novi "$DIR/.env"
fi
# shellcheck disable=SC1091
set -a; . "$DIR/.env"; set +a
if [ ! -f "$DIR/odoo.conf" ]; then
  cat > "$DIR/odoo.conf" <<EOF
[options]
db_host = db
db_port = 5432
db_user = odoo
db_password = $DB_PASSWORD
data_dir = /var/lib/odoo
; one database, database manager closed (D-11)
dbfilter = ^$DB\$
list_db = False
admin_passwd = $(rand)
; workers > 0 starts the websocket server on gevent_port
workers = 2
max_cron_threads = 1
gevent_port = 8072
limit_memory_soft = 629145600
limit_memory_hard = 838860800
limit_time_cpu = 600
limit_time_real = 1200
proxy_mode = True
http_interface = 0.0.0.0
log_level = info
EOF
  chown root:novi "$DIR/odoo.conf" && chmod 644 "$DIR/odoo.conf"
fi
cat > "$DIR/tenants.json" <<EOF
[{"slug":"staging","hosts":["$HOST"],"odooUrl":"http://odoo:8069","wsUrl":"http://odoo:8072","db":"$DB","status":"active"}]
EOF
chown novi:novi "$DIR/tenants.json" && chmod 644 "$DIR/tenants.json"

cd "$DIR"
DC="docker compose"
$DC up -d --wait db
if ! $DC exec -T db psql -U odoo -d postgres -tAc "select 1 from pg_database where datname='$DB'" | grep -q 1; then
  echo "==> creating $DB with $MODULES (several minutes)"
  $DC run --rm --no-deps --entrypoint "" odoo python3 /opt/odoo/setup/odoo --config=/etc/odoo/odoo.conf \
    -d "$DB" -i "$MODULES" --with-demo --stop-after-init
  echo "==> random passwords for every user"
  out=$($DC run --rm --no-deps -T --entrypoint "" odoo python3 /opt/odoo/setup/odoo shell \
    --config=/etc/odoo/odoo.conf -d "$DB" --no-http 2>/dev/null <<'PY' | grep '^NOVI_USER ' || true
import secrets
for u in env["res.users"].with_context(active_test=False).search([("login", "!=", "__system__")]):
    pw = secrets.token_urlsafe(12)
    u.with_context(no_reset_password=True).write({"password": pw})
    print("NOVI_USER", u.login, pw)
env.cr.commit()
PY
)
  [ -n "$out" ] || { echo "setting passwords failed" >&2; exit 1; }
  (umask 077; echo "$out" | sed 's/^NOVI_USER //' > "$DIR/credentials.txt")
  chown root:root "$DIR/credentials.txt"
fi
$DC up -d --wait
echo "==> NOVI staging up: https://$HOST (logins in $DIR/credentials.txt, root only)"
