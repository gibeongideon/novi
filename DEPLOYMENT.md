# NOVI staging deployment (novi.dafeapp.com)

**Temporary setup until the MVP** (DECISIONS D-12). NOVI staging lives on the **MT5 server** (`68.183.91.240`, DigitalOcean Bangalore, 2 vCPU / 4 GB). That server is busy with live trading, so NOVI adds **static files only**: no Docker, no new processes, no measurable load. The server's existing native Caddy serves them, next to `braelaspin.dafeapp.com`.

```text
Browser ──HTTPS──▶ Caddy on MT5 server (native, 80/443, automatic TLS)
                     ├─ braelaspin.dafeapp.com → existing app (unchanged)
                     └─ novi.dafeapp.com      → /opt/novi/progress  (static, basic auth)
GitHub push to main ──▶ Actions builds dashboard ──SSH as user "novi"──▶ /opt/novi/progress
```

- The deploy key logs in as **`novi`**, an unprivileged user with no sudo who owns only `/opt/novi`. It can't touch the trading bots or other apps.
- The workflow only connects if the server presents one of the verified host keys committed in [`deploy/staging/known_hosts`](deploy/staging/known_hosts) (strict OpenSSH checking), so it can never deploy to an impostor. No fingerprint secret is needed; if the server is rebuilt, update that file.
- The **staging Odoo, gateway and web app (P0.3 / P1) will NOT go on this server**, which is already at its memory limit. They need another server (≥ 8 GB) before then.

---

## One-time setup

### 1. Server (from your laptop, in the NOVI repo)
```bash
cd ~/Desktop/CODE/NOVI
bash deploy/staging/run-setup.sh
```
It asks for the dashboard password, hashes it locally, then runs [`setup-server.sh`](deploy/staging/setup-server.sh) on the server through your existing `trader` access. That script:
- creates the `novi` user and `/opt/novi`
- authorises the deploy key for that user only
- backs up `/etc/caddy/Caddyfile`, then appends a `novi.dafeapp.com` block
- validates the new config and reloads Caddy gracefully; if validation fails, nothing changes

At the end, `run-setup.sh` checks that the deploy key can log in. It's safe to re-run.

**Until this step is done, every deploy fails at "Upload and publish" with `Permission denied (publickey)`, and novi.dafeapp.com shows Braelaspin (Caddy's catch-all site).**

### 2. GitHub secrets
In the NOVI repo, go to **Settings → Secrets and variables → Actions**:

| Secret | Value |
|---|---|
| `VPS_HOST` | `68.183.91.240` |
| `VPS_USER` | `novi` |
| `VPS_SSH_KEY` | Full output of `cat ~/.ssh/novi_deploy` (including the BEGIN/END lines) |

### 3. DNS (Cloudflare, `dafeapp.com` zone)
Add `A` record `novi` → `68.183.91.240`, using the **same proxy setting as `braelaspin`**.

### 4. Deploy
Push to `main`, or go to **Actions → Deploy staging → Run workflow**. Then open **https://novi.dafeapp.com** and log in as `novi`.

---

## Undo / move elsewhere later
```bash
ssh -i ~/.ssh/vps_basket_ed25519 trader@68.183.91.240
sudo cp /etc/caddy/Caddyfile.bak-before-novi-* /etc/caddy/Caddyfile && sudo systemctl reload caddy
sudo userdel -r novi && sudo rm -rf /opt/novi
```
Then delete the DNS record and update the GitHub secrets for the new server.

## Troubleshooting
| Symptom | Check |
|---|---|
| `Missing GitHub secret …` / key or fingerprint format error | Step 2 |
| `Permission denied (publickey)` | Step 1 not run yet, or `VPS_USER` is not `novi`. Re-run step 1 (it re-installs the key) |
| `Host key verification failed` / `no verified host key` | `VPS_HOST` must be `68.183.91.240`; if the server was rebuilt, refresh `deploy/staging/known_hosts` from the provider console |
| Certificate / site not reachable | DNS record (step 3); on the server: `sudo journalctl -u caddy -n 50` |
| Login keeps asking | Re-run step 1 with a new password (it won't duplicate the block; to change the password, edit the hash in `/etc/caddy/Caddyfile` and `sudo systemctl reload caddy`) |

---

# NOVI staging with Odoo (novi-staging.dafeapp.com)

DECISIONS D-50. Odoo 20, its database and the gateway (which serves the web app) run on the shared
server **169.58.67.241** next to the dafeapp Odoo instances, which must never be affected.

```text
Browser ──HTTPS──▶ Traefik (existing, dafeapp stack, 80/443, *.dafeapp.com certificate)
                     ├─ rapha-kanna.dafeapp.com … → existing Odoo containers (unchanged)
                     └─ novi-staging.dafeapp.com  → novi-staging-gateway-1:4000   (by container labels)
                                                       └─ internal network → odoo (8069/8072) → db
GitHub: CI on dev ──pushes──▶ ghcr.io/<repo>/gateway:sha-<commit>
        deploy-novi-staging.yml ──SSH as "novi" (forced command)──▶ novi-staging-deploy <sha>
```

**Isolation:** its own compose project (`/opt/novi-staging`), its own PostgreSQL container, no
host ports, Odoo and the database on an internal network with no route out, memory caps (Odoo
1.8 GB, db 512 MB, gateway 256 MB). Traefik's own config is not changed. A deploy only replaces
the gateway; Odoo and its database are never redeployed.

## One-time setup

1. **Images onto the server** (from the laptop; the Odoo image never goes to a registry):
   ```bash
   pnpm odoo:build
   docker build -f infra/images/gateway/Dockerfile -t novi/gateway:bootstrap .
   docker save novi/gateway:bootstrap novi/odoo20:stock | gzip -1 | ssh root@169.58.67.241 'gunzip | docker load'
   ```
2. **Server** (as root, from a copy of `deploy/novi-staging/`; re-runnable):
   ```bash
   scp deploy/novi-staging/{compose.yml,deploy.sh,setup-server.sh} ~/.ssh/novi_staging_deploy.pub root@169.58.67.241:/root/novi-staging-setup/
   ssh root@169.58.67.241 'bash /root/novi-staging-setup/setup-server.sh /root/novi-staging-setup/novi_staging_deploy.pub'
   ```
   Creates user `novi` (docker group, no sudo; its only key runs `/usr/local/bin/novi-staging-deploy`),
   `/opt/novi-staging` with generated secrets, and the `novi_staging` database with demo data. Every
   user gets a random password: `/opt/novi-staging/credentials.txt` (root only).
3. **GitHub** (repo → Settings → Secrets and variables → Actions):
   - `STAGING_HOST` = `169.58.67.241` (its host keys are pinned in `deploy/novi-staging/known_hosts`)
   - `STAGING_SSH_KEY` = the full private key `~/.ssh/novi_staging_deploy`
4. **Registry access for the server** (packages are private): create a classic token with only
   `read:packages`, then once on the server: `su - novi -c 'docker login ghcr.io -u <github user>'`.
5. **DNS** (Cloudflare, `dafeapp.com`): `novi-staging` A → `169.58.67.241`, DNS only.

## Deploy, check, roll back

- Every push to `dev` (staging's branch; `main` is not deployed here): CI → images → **Deploy NOVI staging**. Manually: Actions → Deploy NOVI
  staging → Run workflow (optionally a commit sha).
- The deploy pulls `gateway:sha-<commit>`, switches, checks `https://novi-staging.dafeapp.com/healthz`
  and Odoo's `/web/webclient/version_info` through Traefik, and rolls back to the previous image if
  either fails.
- On the server: `cd /opt/novi-staging && docker compose ps` / `docker compose logs -f gateway`.
- **Remove everything:** `cd /opt/novi-staging && docker compose down -v`, then
  `userdel -r novi; rm -rf /opt/novi-staging /usr/local/bin/novi-staging-deploy`.
