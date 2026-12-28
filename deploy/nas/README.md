# Hosting River Life on a Synology DS225+

The whole site runs on the NAS: website (nginx), API, a new PostgreSQL 17,
Redis, and a Cloudflare Tunnel. Customers reach it at one HTTPS address
through Cloudflare. No NAS port is opened to the internet, and PostgreSQL and
Redis cannot be reached from outside the stack.

```
Visitor -> Cloudflare -> cloudflared -> web (nginx) -> api -> postgres / redis
```

The existing PostgreSQL 16 container on the NAS is not used or changed. This
stack has its own PostgreSQL 17 (the version the project is tested on).

The DS225+ is x86-64 (Intel), so the normal images run as they are. With
the stock 2 GB RAM the stack fits (it uses a few hundred MB), but images are
built on a PC and copied over, because building the frontend on the NAS is
slow and can run out of memory.

## What you need

- DSM 7 with **Container Manager** installed
- **SSH** turned on: Control Panel > Terminal & SNMP > Enable SSH
- A domain on Cloudflare, and access to **Cloudflare Zero Trust**
- Docker on your PC (to build the images)

## 1. Create the tunnel and public hostname (Cloudflare)

1. Zero Trust > Networks > Tunnels > **Create a tunnel** > Cloudflared.
   Name it, for example, `riverlife`.
2. Copy the **token** from the install command (the long string after
   `--token`). It goes in `TUNNEL_TOKEN` below. Don't run the install command.
3. Add a **public hostname**, for example `riverlife.<your-domain>`:
   - Service type: `HTTP`
   - URL: `web:80`
4. **Don't put this hostname behind Cloudflare Access.** If you protect your
   NAS with an Access login, that is fine for the NAS's own hostname, but
   customers, Google sign-in and Omise webhooks must reach this one without a
   login page.

If you already run a cloudflared container for the NAS, you can still use a
separate tunnel for this stack. That keeps the site independent of your
NAS access setup.

## 2. Prepare the folder on the NAS

SSH in (`ssh you@nas-address`) and run:

```bash
sudo mkdir -p /volume1/docker/riverlife/{uploads,backups,incoming}
sudo chown "$USER" /volume1/docker/riverlife/incoming      # ship.sh uploads images here
sudo chown 1000:1000 /volume1/docker/riverlife/uploads   # API runs as uid 1000
cd /volume1/docker/riverlife
```

Copy these files from `deploy/nas/` in the repo into that folder:
`compose.yaml`, `nginx.conf.template`, `backup.sh`, `.env.example`.
From your PC:

```bash
scp deploy/nas/{compose.yaml,nginx.conf.template,backup.sh,.env.example} you@nas-address:/volume1/docker/riverlife/
```

(If `scp` is refused, enable SFTP in DSM: Control Panel > File Services >
FTP > SFTP, or use File Station to upload them.)

On the NAS:

```bash
cd /volume1/docker/riverlife
sudo chmod 755 backup.sh
sudo cp .env.example .env && sudo chmod 600 .env
sudo vi .env
```

Fill in `.env`:

| Setting | Value |
|---|---|
| `POSTGRES_PASSWORD`, `ADMIN_PASSWORD` | Long random values: `openssl rand -base64 32` |
| `WEB_ORIGIN` | `https://riverlife.<your-domain>`: exactly the public hostname from step 1 |
| `TUNNEL_TOKEN` | The token from step 1 |
| Subnets / IPs | Leave as they are unless they clash. Check: `sudo docker network inspect $(sudo docker network ls -q) \| grep Subnet` |
| SMTP | Your mail provider's details (needed for sign-up codes and booking emails) |

Optional: Omise test keys (`OMISE_SECRET_KEY`) and Google sign-in
(`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) also go in `.env`. Empty values
keep those features off.

## 3. Build on your PC and send to the NAS

From the repo root on your PC (commit your changes first):

```bash
deploy/nas/ship.sh you@nas-address
```

It prints the tag it loaded. Put it in `.env` as `RIVERLIFE_TAG=<tag>`.

## 4. Start the stack

```bash
cd /volume1/docker/riverlife
sudo docker compose config -q && echo ok      # validate; -q keeps secrets off screen
sudo docker compose up -d
sudo docker compose ps
sudo docker compose logs api --tail 30
```

The API creates its tables on first start. The stack then appears in
Container Manager > Project, where you can start, stop and read logs. Keep
editing it through the files in this folder, not through the UI.

## 5. Check it works

- Open `https://riverlife.<your-domain>/api/v1/health`. It should show `{"status":"ok"}`.
- Staff access: sign up on the site (needs SMTP), then make that account the
  owner once:
  `sudo docker compose exec postgres psql -U riverlife -d riverlife -c "UPDATE users SET role='owner', auth_version=auth_version+1 WHERE email='you@example.com';"`
  Log in again; `/dashboard` and `/operator` appear. Give other staff roles
  from the dashboard. (`ADMIN_PASSWORD` is still required by the API but no
  current page uses it for login.)
- **Real visitor IPs:** visit from two different networks (for example home
  Wi-Fi and phone data), then run
  `sudo docker compose logs web --tail 20`. The two visits should show two
  different public IPs, not the same `172.31.x.x` address. If they all show
  `172.31.11.10`, rate limiting would treat every visitor as one person:
  check that `CLOUDFLARED_IP` in `.env` matches the cloudflared container.
- Google sign-in: add `https://riverlife.<your-domain>/api/v1/auth/google/callback`
  to the OAuth client (see `docs/google-login.md`).
- Omise (test): set the webhook to
  `https://riverlife.<your-domain>/api/v1/payments/omise/webhook`.

## 6. Nightly backups

Create the backup job once:

```bash
sudo docker compose --profile backup create backup
sudo docker start -a riverlife-backup     # test run; prints "backup ok: ..."
ls -l backups/
```

Schedule it in DSM: Control Panel > Task Scheduler > Create > Scheduled
Task > User-defined script.
- User: `root`
- Schedule: daily, for example 03:00
- Script: `docker start riverlife-backup`

Dumps older than `BACKUP_KEEP_DAYS` (14) are removed. **Copy
`/volume1/docker/riverlife/backups` and `uploads` off the NAS** with Hyper
Backup (to cloud storage or a USB drive). A backup that only lives on the
same disks doesn't protect you from a failed NAS.

Admin pictures (food, wine) are stored inside the database, so the nightly dump
already contains them and restoring a dump brings them back. The `uploads`
folder now only holds payment-slip attachments from the older demo flow. Images
uploaded by earlier versions are copied into the database automatically the
first time the new version starts.

Restore (replaces the current data; stop the API first with `sudo docker compose stop api`):

```bash
# Backups are root-only files, so read them through sudo sh -c.
F=backups/riverlife-YYYYmmdd-HHMMSS.dump        # pick one: sudo ls -t backups
sudo sh -c "docker compose exec -T postgres pg_restore --clean --if-exists --no-owner -U riverlife -d riverlife < $F"
```

Test a backup without touching live data (do this once after setup):

```bash
F=backups/$(sudo ls -t backups | grep '^riverlife-.*\.dump$' | head -1)
sudo docker compose exec postgres createdb -U riverlife restore_test
sudo sh -c "docker compose exec -T postgres pg_restore --no-owner -U riverlife -d restore_test < $F"
sudo docker compose exec postgres psql -U riverlife -d restore_test -c "SELECT email, role FROM users;"
sudo docker compose exec postgres dropdb -U riverlife restore_test
```

## Updating

```bash
# PC
deploy/nas/ship.sh you@nas-address          # prints the new tag
# NAS
cd /volume1/docker/riverlife
sudo docker start -a riverlife-backup       # fresh backup first
sudo sed -i 's/^RIVERLIFE_TAG=.*/RIVERLIFE_TAG=<new-tag>/' .env
sudo docker compose up -d
sudo docker compose logs api --tail 30
```

To roll back, set the previous tag again and run `up -d`. Old images stay
on the NAS until removed. Database changes are applied by the new API version
at start-up and may not be readable by an older version, which is why the
backup comes first.

## Never

- Run the integration or browser tests against this database. They write
  records and consume queued emails.
- Run `docker compose down -v`. It deletes the database volume.
- Publish ports for PostgreSQL or Redis.
- Set `DEMO_MODE=false` before Omise has live keys (the API refuses Omise in
  test mode without demo mode). Set it to false when going live.
