# Deploying JudgeTrust to a server

This runs JudgeTrust on a Linux server with HTTPS, its own Ollama, locked-down sign-up, daily
backups, health checks, and one-command updates with automatic rollback.

```
 Internet ──443──▶ Caddy (HTTPS, auto certificates)
                      │  edge network
                      ▼
                  JudgeTrust app ──▶ /data (SQLite, volume)      backup ──▶ ./backups (daily)
                      │  internal network (no internet)
                      ▼
                    Ollama ──▶ models (volume)
```

Only Caddy is reachable from outside. Ollama has no internet route at all; it downloads a model only when
you run `./jt pull-model`.

**Using Oracle Cloud's free server? Follow [ORACLE-SETUP.md](ORACLE-SETUP.md)**: click-by-click, and GitHub
sets the server up for you. The rest of this page is the reference.

## 1. Pick a server

| | CPU / RAM | Cost | Notes |
|---|---|---|---|
| **Oracle Cloud Always Free** (Ampere A1) | 4 Arm cores / 24 GB | free | Card needed to sign up (for verification). Free Arm capacity sometimes runs out; retry or try another region |
| Hetzner, DigitalOcean, AWS Lightsail… | 4 vCPU / 8–16 GB | about ₹600–1,500 a month | Easiest to get, steady performance |

Rough guide: a 3–4B model needs about 4–6 GB of RAM. Judge and target running together need about twice that.
Use Ubuntu 22.04 or 24.04.

On Oracle: create the instance with shape **VM.Standard.A1.Flex**, 4 OCPU, 24 GB, image **Ubuntu 24.04**,
and add your SSH key. Then in **Networking → your VCN → Security List**, add ingress rules for
**TCP 80** and **TCP 443** from `0.0.0.0/0`.

## 2. A name for it

Either point a domain's **A record** at the server's public IP, or use a free address that needs no setup:
`129-146-12-34.sslip.io` (your IP with dashes). HTTPS certificates are issued automatically either way.

## 3. Install

```bash
ssh ubuntu@<server-ip>
git clone https://github.com/<you>/judgetrust.git
cd judgetrust/deploy
sudo bash setup.sh
```

`setup.sh` fixes line endings and permissions (in case the files went through Windows), installs Docker, opens ports 22/80/443 (including Oracle's built-in firewall rules), asks
for your domain and email, builds the image and starts everything. When it finishes:

```bash
./jt pull-model qwen2.5:3b         # download a model; only ever when you ask
./jt pull-model llama3.2:3b        # a second model, so the judge isn't grading itself
./jt status
```

Then open `https://<your domain>/signup`. With the default `SIGNUP_MODE=first_only`, the first account
(yours) is allowed and sign-up closes after it. Add other people with:

```bash
./jt create-admin teammate@example.com "Their Name"
```

## 4. Everyday commands

| Command | What it does |
|---|---|
| `./jt status` | containers, health, readiness (database, schema, Ollama), disk, backups |
| `./jt logs app` | follow the app's logs (JSON lines) — also `caddy`, `ollama`, `backup` |
| `./jt backup` | back up now (into `deploy/backups/`) |
| `./jt restore backups/FILE.db` | stop the app, restore, start (the current database is kept beside it) |
| `./jt update v2.2.0` | back up, pull that image, restart; **rolls back automatically** if it isn't healthy |
| `./jt rollback` | return to the image that ran before the last update |
| `./jt down` / `./jt up` | stop / start (data is kept in volumes) |

## 5. Releases and automatic deploys

**Simplest (servers built from source, e.g. the Oracle setup):** the **Server setup** workflow prepares the
server once; with the repository variable `DEPLOY_ENABLED=true`, the **Deploy** workflow then deploys every
push to `main` (`./jt redeploy`: backup, rebuild, health check, automatic rollback to the previous commit).

**Registry images (optional):**

1. Push the code to GitHub. The **CI** workflow checks every push: lint, all tests, typecheck, build, the
   Docker image, and the deploy config (compose, Caddyfile, shell scripts).
2. Tag a release: `git tag v2.2.0 && git push --tags`. The **Release** workflow builds the image for x86
   **and** Arm (Oracle's free servers are Arm) and publishes `ghcr.io/<you>/judgetrust:v2.2.0`.
3. On the server, set `JT_IMAGE=ghcr.io/<you>/judgetrust:v2.2.0` in `deploy/.env`. From then on,
   `./jt update v2.3.0` switches versions. If the image is private, run `docker login ghcr.io` on the
   server once (with a GitHub token that can read packages).
4. Optional, hands-free: in the GitHub repo settings, add the variable `DEPLOY_FROM_REGISTRY=true` and the
   secrets `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` (a key made only for deploys) and
   `DEPLOY_KNOWN_HOSTS` (the output of `ssh-keyscan <server-ip>`). Each tag then deploys itself, and a
   failed health check rolls back.

## 6. Backups (read this)

The backup container copies the database every day at `BACKUP_HOUR_UTC` and keeps `BACKUP_KEEP_DAYS`
days, in `deploy/backups/`. **That's still the same disk.** If the server dies, those copies die with it.
Copy them somewhere else regularly, for example to your PC:

```bash
scp ubuntu@<server-ip>:judgetrust/deploy/backups/judgetrust-*.db ./judgetrust-backups/
```

Backups contain password hashes. Keep them private. Test a restore now and then (`./jt restore …`).

## 7. Monitoring

- `https://<domain>/api/health` answers 200 when the app and database work. Point a free uptime monitor
  (UptimeRobot, Better Stack) at it to get an email when the site goes down.
- `https://<domain>/api/ready` also reports the schema version and whether Ollama answers (503 only if
  JudgeTrust itself can't work).
- Logs are JSON, one line per event, rotated at 10 MB × 5 per container.

## 8. Security checklist

- [x] HTTPS everywhere, HSTS on, certificates renewed automatically
- [x] Secure, httpOnly, SameSite cookies; cross-site requests refused
- [x] Sign-up closed after the first account; admins add people
- [x] Labellers can read and label only; every action is in the Activity log
- [x] API docs off in production; Ollama not reachable from outside and not even from the internet
- [x] App runs as a non-root user; memory limits on the app and Ollama
- [ ] Keep Ubuntu patched: `sudo apt update && sudo apt upgrade` (or enable `unattended-upgrades`)
- [ ] SSH with keys only (Oracle's default); consider `fail2ban`
- [ ] Copy backups off the server (section 6)
- [ ] Pin `OLLAMA_VERSION` to a version you've tested

## 9. Limits to know

- **One server, one process.** SQLite and the built-in job runner suit a team, not thousands of users.
  Scaling out would mean PostgreSQL and a separate worker; that's a future step, not a setting.
- **CPU-only models are slow.** A 3B model on 4 Arm cores takes several seconds per answer. Keep
  evaluations to tens or hundreds of cases, or use a GPU server.
- `./jt update` restarts the app. A run in progress at that moment is marked interrupted; resume or rerun
  it afterwards.

## Troubleshooting

| Problem | Fix |
|---|---|
| Browser can't reach the site | Oracle: security list ingress for 80/443. Check `sudo ufw status`. DNS must point at this IP |
| Certificate errors right after setup | Caddy gets the certificate on the first visit; wait a minute. `./jt logs caddy` shows why if it fails (usually DNS or port 80 closed) |
| "Ollama unreachable" in `./jt status` | `./jt logs ollama`. Out of memory? Lower `OLLAMA_MAX_LOADED_MODELS` or use a smaller model |
| Model list is empty in the app | Pull one: `./jt pull-model qwen2.5:3b` |
| Update rolled back | `./jt logs app` shows why; the pre-update backup is in `backups/*-manual.db` |
| Oracle "Out of capacity" when creating the server | Try again later, another availability domain, or 2 OCPU / 12 GB |
