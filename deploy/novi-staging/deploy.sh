#!/usr/bin/env bash
# NOVI staging deploy (D-50). The CI key's forced command (authorized_keys of user "novi"), so
# that key can do exactly this and nothing else:
#   deploy <40-char git sha>   pull ghcr.io/<repo>/gateway:sha-<sha>, switch, check, roll back on failure
#   status                     what runs
# Only the gateway changes on a deploy; Odoo and its database are left alone.
set -euo pipefail
cd /opt/novi-staging
REPO_IMAGE=ghcr.io/gibeongideon/novi/gateway

req="${SSH_ORIGINAL_COMMAND:-$*}"
case "$req" in
  "deploy "*) sha="${req#deploy }" ;;
  status) docker compose ps; exit 0 ;;
  *) echo "usage: deploy <git sha> | status" >&2; exit 2 ;;
esac
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo "not a full git sha: $sha" >&2; exit 2; }

# a dropped SSH connection (cancelled CI run) must not stop a deploy halfway through switching
trap '' HUP
exec 9>.deploy.lock
flock -w 600 9 || { echo "another deploy is still running" >&2; exit 1; }

host=$(sed -n 's/^STAGING_HOST=//p' .env)
old=$(sed -n 's/^GATEWAY_IMAGE=//p' .env)
new="$REPO_IMAGE:sha-$sha"

switch() {
  sed -i "s|^GATEWAY_IMAGE=.*|GATEWAY_IMAGE=$1|" .env
  docker compose up -d --no-deps gateway
}
# through Traefik, as a user arrives: the app, then Odoo behind the gateway
healthy() {
  for _ in $(seq 30); do
    if curl -fsS -o /dev/null --resolve "$host:443:127.0.0.1" "https://$host/healthz" &&
      curl -fsS -o /dev/null --resolve "$host:443:127.0.0.1" -H 'Content-Type: application/json' \
        -d '{"jsonrpc":"2.0","method":"call","params":{}}' "https://$host/web/webclient/version_info"; then
      return 0
    fi
    sleep 2
  done
  return 1
}

echo "==> pulling $new"
docker pull -q "$new"
echo "==> switching gateway: $old -> $new"
switch "$new"
if healthy; then
  echo "==> live: https://$host ($sha)"
  # keep the three newest NOVI gateway images, never anyone else's
  docker images "$REPO_IMAGE" --format '{{.Repository}}:{{.Tag}}' | tail -n +4 | xargs -r docker rmi >/dev/null 2>&1 || true
else
  echo "::error::health check failed; rolling back to $old" >&2
  docker compose logs --tail 50 gateway >&2 || true
  switch "$old"
  healthy && echo "rolled back to $old" >&2 || echo "::error::rollback is unhealthy too" >&2
  exit 1
fi
