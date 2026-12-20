# Self-Hosting TrustRed CMS

**[First website? Follow the guided setup](QUICKSTART.md)**. The numbered
instructions below cover manual Docker deployment with your own reverse proxy.

Run the web service and its shared worker from one verified
[TrustRed CMS image](https://hub.docker.com/r/synitio/trustred-cms).
Use the registry digest recorded for the tested release. If it is unavailable,
postpone the upgrade. For a local source build follow [development](DEVELOPMENT.md).
See [architecture](ARCHITECTURE.md) for storage and [API](API.md) for access and export contracts.

Pushes and pull requests run checks only. Candidate publication and production
promotion require separate manual dispatches on `main`. Store both
`DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` as Actions secrets with write access
limited to the destination repository. See [release verification](#courses-release-verification).
Pin both services to the tested digest in production.

Image builds use a public build-only `PAYLOAD_SECRET` placeholder because Next.js
loads the Payload configuration while collecting page data. The placeholder is
not retained as a runtime environment variable. Every deployed container still
requires its own stable `PAYLOAD_SECRET`.

This guide targets a Linux server with Docker Engine, Docker Compose v2, a domain,
and an HTTPS reverse proxy. The product is free for uses permitted by the
[PolyForm Noncommercial License 1.0.0](../LICENSE). Commercial use requires a
separate license from [synit.io](https://www.synit.io/products/trustred).

## Guided installation for operators

The production workflow prepares `Start-TrustRed.html` before updating
`latest`. A packaging failure stops promotion. After verifying the new alias,
the workflow uploads the installer and `release.json` together. If the upload
fails, check the registry before retrying. The alias may already have moved.

### Project website and public installer downloads

Once enabled, [GitHub Pages](https://synit-io.github.io/trustred-cms/) serves the
project and product pages, the documentation and the
[HTML assistant](https://synit-io.github.io/trustred-cms/Start-TrustRed.html),
[ZIP download](https://synit-io.github.io/trustred-cms/Start-TrustRed.zip)
and [SHA-256 checksums](https://synit-io.github.io/trustred-cms/SHA256SUMS)
without sign-in. These URLs survive Actions artifact expiry. Retain the
installer and release record separately for recovery. No acceptance records,
site settings or setup codes are published to Pages.

1. In repository **Settings → Pages**, choose **GitHub Actions** as the source.
2. For the first deployment, open **Actions → Publish TrustRed site →
   Run workflow** on `main`. Enter the numeric run ID for the successful
   **Promote verified CMS candidate** run that produced the current `latest`.
   Use the promotion run, not the candidate build. This does not move Docker tags.
3. Future promotions publish automatically. The Pages job checks the promotion
   run, manifest and current Docker Hub digest. A failure can leave the prior
   download online. Check the registry and repeat step 2 while the matching
   release artifact is still available.

Changes to the [Markdown site](DEVELOPMENT.md#project-website) on `main`
also trigger deployment. These builds preserve the public installer after
checking its checksum and image digest against Docker Hub. If no public
checksums exist yet, the workflow looks up the latest successful promotion.
If verification fails, the workflow stops before deployment.

After deployment check the public ZIP and HTML against the archived installer
without signing in. The assistant embeds the promoted image digest and a
pinned Caddy image. Review both when preparing future releases.

### Fresh server setup

The generated Bash script runs once as root. Use provider cloud-init or copy
the downloaded script to a fresh Ubuntu 24.04 LTS AMD64 server, inspect it
and run `sudo bash trustred-install.sh`. Keep ports 80 and 443 free. Allow
outbound package, registry and certificate requests. Ubuntu's Universe
repository supplies `docker-compose-v2`. Preinstalled Docker must already
have a running daemon, Compose v2 with wait support and OpenSSL.

The script refuses to overwrite `/opt/trustred-cms`. It creates a private
directory with `.env`, `docker-compose.yml`, local `data/` and `media/` for UID
1001, plus `certificates/` and `caddy-config/`. The server generates
`PAYLOAD_SECRET`. Only the app receives `SETUP_TOKEN_SHA256`, the lowercase
SHA-256 digest of a random browser code. Never supply both token settings.
If the code is lost **before the first user exists**, prepare again for the
same address, save the new code and replace only the `SETUP_TOKEN_SHA256`
line in the server's `.env` with that line from the new script. Run
`docker compose up -d --wait app` from the installation directory as root.
Keep the original application secret. After setup the first-user check
blocks reuse. For manual setups use the separate token procedure below.

Check `sudo cloud-init status --long` on first boot. For a failed install,
inspect `/var/log/cloud-init-output.log` privately. From a root shell run:

```bash
cd /opt/trustred-cms
docker compose config --quiet
docker compose ps
docker compose logs --tail=50 app course-worker https
```

If only a download failed, fix connectivity and run `docker compose pull`
then `docker compose up -d --wait` in that directory. Verify HTTPS and
`/ready` externally. A running proxy alone does not confirm certificate
issuance. Never expose port 3000. Use the [backup procedure](#backups)
and [update procedure](#updates) below. During maintenance stop `https`
first and restart it once the site is ready. Protect its certificate keys.

## 1. Prepare the server

Install current Docker Engine and the Docker Compose plugin using the
instructions for your Linux distribution. Verify both commands:

```bash
docker --version
docker compose version
```

Create the deployment directory and persistent storage. The image runs as UID and
GID `1001`, so the mounted directories must be writable by that account.

```bash
sudo mkdir -p /opt/trustred-cms/data /opt/trustred-cms/media
sudo chown -R 1001:1001 /opt/trustred-cms/data /opt/trustred-cms/media
cd /opt/trustred-cms
```

## 2. Create the environment file

Generate independent application and setup secrets:

```bash
openssl rand -hex 32
openssl rand -hex 32
```

Create `/opt/trustred-cms/.env`. Replace the digest placeholder with the
64 hexadecimal characters from the release record. Never substitute a
moving tag. Keep the previous digest with the stopped backup.

```dotenv
TRUSTRED_IMAGE=synitio/trustred-cms@sha256:<verified-digest>
DATABASE_URL=file:./data/trustred-cms.db
PAYLOAD_SECRET=replace-with-the-generated-secret
SETUP_TOKEN=replace-with-the-second-generated-secret
TRUSTRED_PUBLIC_ORIGIN=https://cms.example.org
SITE_TIMEZONE=Europe/Berlin
TRUSTRED_RUN_MIGRATIONS=true

S3_BUCKET=
S3_REGION=
S3_ENDPOINT=
S3_ACCESS_KEY_ID=
S3_SECRET_ACCESS_KEY=
S3_FORCE_PATH_STYLE=false
```

Protect the file:

```bash
chmod 600 .env
```

Keep `PAYLOAD_SECRET` stable. Replacing it invalidates existing sessions and may
break data protected with that secret. The application requires `PAYLOAD_SECRET`
in every environment. For this manual example, `SETUP_TOKEN` is required to create the first
super-admin. Rotate it after setup and keep the replacement private.
Set `TRUSTRED_PUBLIC_ORIGIN` to the exact browser origin of this installation,
including `https://` and any non-default port. Payload uses it to reject
cookie-authenticated REST writes from other origins. Production startup fails
without it; changing the public host requires updating this setting.

## 3. Create the Compose file

Create `/opt/trustred-cms/docker-compose.yml`:

```yaml
name: trustred-cms

services:
  app:
    image: ${TRUSTRED_IMAGE:?Set TRUSTRED_IMAGE to the verified digest}
    restart: unless-stopped
    stop_grace_period: 30s
    env_file:
      - .env
    environment: &cms-environment
      DATABASE_URL: ${DATABASE_URL:-file:./data/trustred-cms.db}
      PAYLOAD_SECRET: ${PAYLOAD_SECRET:?Set PAYLOAD_SECRET in .env}
      SETUP_TOKEN: ${SETUP_TOKEN:?Set SETUP_TOKEN in .env}
      TRUSTRED_PUBLIC_ORIGIN: ${TRUSTRED_PUBLIC_ORIGIN:?Set TRUSTRED_PUBLIC_ORIGIN in .env}
      SITE_TIMEZONE: ${SITE_TIMEZONE:-Europe/Berlin}
      TRUSTRED_RUN_MIGRATIONS: ${TRUSTRED_RUN_MIGRATIONS:-true}
    ports:
      - '127.0.0.1:3000:3000'
    volumes:
      - ./data:/app/data
      - ./media:/app/media

  course-worker:
    image: ${TRUSTRED_IMAGE:?Set TRUSTRED_IMAGE to the verified digest}
    command: ['node', 'scripts/course-worker.js']
    env_file: [.env]
    environment:
      <<: *cms-environment
      TRUSTRED_RUN_MIGRATIONS: 'false'
    depends_on:
      app:
        condition: service_healthy
    volumes:
      - ./data:/app/data
    healthcheck:
      test: ['CMD', 'node', 'scripts/course-health.js']
      interval: 60s
      timeout: 10s
      start_period: 90s
      retries: 3
    restart: unless-stopped
    stop_grace_period: 90s
```

Binding to `127.0.0.1` keeps the application port off the public network. Publish
the site through an HTTPS reverse proxy.

## 4. Start the application

For a new installation, start both services. The worker handles form mail
even with Courses disabled. For existing data, follow [updates](#updates)
to avoid resuming dispatch before reconciliation.

```bash
docker compose config --images
docker compose pull
docker compose up -d --wait
```

Check the container and startup migration:

```bash
docker compose ps
docker compose logs -f app
```

The entrypoint runs pending migrations before starting Next.js. Leave
`TRUSTRED_RUN_MIGRATIONS=true` during normal operation. Disable it only for a
specific recovery procedure.

The form and post schema migration adds nullable columns for built-in form keys
and post-version demo markers. It preserves saved forms, submissions, and post
versions, including values already present from development schema push. The
migration's rollback keeps the added columns and their values.

The update to Payload `3.90.2` adds the nullable
`users.reset_password_requested_at` column for password-reset throttling. The
committed migration accepts databases already updated by development schema
push and preserves existing users, password hashes, and sessions. Run migrations
before starting the updated server. Rollback removes this throttling timestamp;
the ordinary password-reset token and expiry fields remain unchanged.

Payload now rejects unsafe SVG/XML uploads more strictly. Existing media files
are not rewritten. New valid JPEG uploads and all configured image sizes are
covered by regression checks; external S3 connectivity requires verification
with the installation's storage service.

## 5. Configure HTTPS

Point the domain's DNS record at the server. Forward HTTPS traffic to
`127.0.0.1:3000` and preserve the original host and protocol headers.

Minimal Caddy example:

```caddyfile
cms.example.org {
  reverse_proxy 127.0.0.1:3000
}
```

Minimal Nginx location block:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Real-IP $remote_addr;
}
```

Configure a suitable request-body limit in the proxy when editors upload large
media files. TrustRed's file limit is 10 MiB; allow multipart overhead in the
proxy limit. Overwrite `X-Forwarded-Host`, `X-Forwarded-Proto`, and client-address
headers at the trusted proxy boundary.

For Nginx installations, optional per-address API throttling can be configured
in the `http` block with `limit_req_zone $binary_remote_addr zone=trustred:10m
rate=10r/s;` and applied to an API location with `limit_req zone=trustred
burst=20 nodelay;`. Tune the limit for the installation, keep health probes out
of the limited location, and return `429` with `limit_req_status 429;`.

## 6. Complete first-run setup

Open `https://cms.example.org/setup` after the first start and enter the
`SETUP_TOKEN` from `.env`. The token-protected, transactional setup creates the
first `super-admin` user and captures the initial organization, branding,
contact, imprint, and optional SMTP settings.

After setup:

- editors use `/manage`
- super-admin maintenance remains available at `/admin`
- public content is served from `/`

Do not share the setup token. Rotate it after setup succeeds.

## Persistent data

Default local storage uses:

- `/app/data` for the SQLite database
- `/app/media` for uploaded media and generated image sizes

Both paths are mounted from the deployment directory. Back up `data`, `media`,
`.env`, and `docker-compose.yml` together. SMTP configuration stored through the
management UI resides in the database and is therefore included in the database
backup.

SMTP passwords are stored with AES-256-GCM using a key derived from the stable
`PAYLOAD_SECRET`. Startup migrations encrypt existing plaintext values;
unchanged saved passwords remain valid. Back up the original secret with the
database. To rotate that secret, re-enter the SMTP password under the new key.
Older backups may still contain plaintext credentials and need appropriate
access controls. Encryption does not replace host and backup permissions.

### Optional S3-compatible media storage

Set all required S3 values in `.env` to move uploaded media to S3-compatible
storage:

```dotenv
S3_BUCKET=trustred-media
S3_REGION=eu-central-1
S3_ENDPOINT=https://s3.example.org
S3_ACCESS_KEY_ID=replace-me
S3_SECRET_ACCESS_KEY=replace-me
S3_FORCE_PATH_STYLE=false
```

`S3_ENDPOINT` is optional for AWS S3 and normally required for other compatible
providers. When S3 is configured, Payload disables local media storage. Back up
the bucket according to the storage provider's procedures.

## Backups

Local SQLite databases use write-ahead logging even with Courses disabled.
Keep the database on local storage with SQLite file locking. Stop all writers,
including any separate worker, and archive the whole data directory with any
`-wal` and `-shm` files. Copying only the database can lose committed writes.

These commands use the bind mounts and service names in the deployment
example above. The repository Compose file uses `trustred` as its web service
and named volumes. Snapshot those volumes separately if you use that file.

Block web traffic and pause external schedules first. Record which services
were active. Stop the worker and wait for it to exit
before stopping the web service. Include any other processes with write access.
Keep the maintenance window in place during an upgrade or cutover.

```bash
cd /opt/trustred-cms
docker compose ps
docker compose stop course-worker
docker compose stop app
docker compose ps
```

For guided installs also stop the proxy and append `certificates caddy-config`
to the archive command. Restart the proxy with `docker compose start https`
after starting the app for the external readiness check.

Check that all writers have stopped. Use a private backup directory outside
the deployment. Keep the matching image digest and any external media snapshot
with the backup record. The archive contains secrets.

```bash
sudo install -d -m 700 /opt/trustred-backups
sudo tar -czf "/opt/trustred-backups/trustred-$(date -u +%Y%m%dT%H%M%SZ).tar.gz" \
  data media .env docker-compose.yml
```

For a routine backup, restart the web service with `docker compose start app`
and check `/ready` before restarting any previously active worker with
`docker compose start course-worker`. Resume only the
previous schedules. Copy backups to approved protected storage and test
restoration regularly.

## Updates

After the backup, keep dispatch stopped. Change only `TRUSTRED_IMAGE` in
the deployment environment to select the approved release. Confirm
`docker compose config --images app course-worker` lists only that image.
The guided installation also has a separately pinned Caddy image.
On existing sites leave Courses disabled, check that pages, media, staff
permissions and existing routes still work, then configure Courses separately.
Keep form retries stopped until delivery history is reconciled. Use the same image digest for both
services and let only the web startup process run migrations. Start only the web service until the queues are reviewed.

```bash
docker compose pull
docker compose up -d --wait app
docker compose logs --tail=100 app
```

Verify migrations, `/ready`, staff access and public pages. Before resuming
Courses confirm the correct database, pending orders, sent identities and
queue. When authorized, start the worker with
`docker compose up -d course-worker` and check its health
before reopening traffic. Never run two schedulers for one installation.

## Rollback

Stop the web service, worker and any external schedules as for backup. Preserve
the failed target. Restore into an empty isolated directory with outbound mail,
provider access and dispatch blocked. Restore the matching Compose file, image
digest, application secret, database and media snapshot. Set restored data and
media ownership to UID/GID `1001`. Verify database integrity, media references,
login and public pages before considering a switch. Older images may not
understand newer schemas or encrypted SMTP passwords.

For a rehearsal, prefer a separate offline test machine. Restore a copy into
a new directory. The guided Compose file fixes the project name to
`trustred-cms`, so changing directories alone can still target production.
Use an unused project name with `docker compose -p trustred-restore-test`
for **every** rehearsal command, including shutdown. Verify that every bind
mount points to the restored copy. Leave the live server and its volumes alone.

Load the matching image before disconnecting the test environment. Keep
outbound networking blocked and the worker and public proxy stopped. For the
guided installation run the following from the restored directory on that
isolated machine.

```bash
docker compose -p trustred-restore-test up -d --no-deps --pull never --wait app
docker compose -p trustred-restore-test exec -T app node -e \
  "fetch('http://127.0.0.1:3000/ready').then(r => process.exit(r.ok ? 0 : 1))"
```

For browser checks use a test-only HTTPS proxy on the isolated machine.
Match `TRUSTRED_PUBLIC_ORIGIN` in the restored copy to that private test
address. Keep production DNS unchanged. Check `/health`, `/ready`, public
content, restricted records, staff permissions and media files. Compare the
migration list and stored file checksums with the backup. After testing, run
`docker compose -p trustred-restore-test down` from the restored directory.
[The container rehearsal](DEVELOPMENT.md#offline-upgrade-and-restore) demonstrates these checks with synthetic data.

An older backup omits every later write. If any CMS write, callback, payment
or delivery occurred after the backup, preserve those changes and reconcile
forward before reopening. Never extract over the active deployment. Follow the
[Courses rollback procedure](COURSES_MIGRATION.md#94-rollback-and-recovery)
for either side of the first external effect or target write.

## Health and logs

The image checks `/ready` every 30 seconds after a 40-second startup allowance.
`/health` checks the HTTP process; `/ready` also verifies database access and
returns `503` when unavailable. The entrypoint uses `exec` so Next.js receives
shutdown signals; Compose allows 30 seconds for shutdown.

Payload writes operational logs to the container output. Mutation events use
`event: audit` with actor/document IDs and operation names, without document
bodies, passwords, or submitted form contents. These are hook events, not a
tamper-proof audit store; a later transaction rollback can still invalidate a
logged mutation. Configure log rotation and retention on the Docker host, and
monitor readiness and container health through the installation's existing
monitoring service. Automatic restart of unhealthy containers and off-host
alert delivery require an external supervisor.

## Hourly practice site

Use this for training or evaluating TrustRed. It builds the demo from the
checked-out source, so it works before the next image promotion. On a
computer with Docker Compose, open the repository folder and run:

```sh
docker compose -f deploy/demo.compose.yaml up -d --build --wait
```

1. Open [localhost:3080](http://localhost:3080/). The first build can take several minutes.
2. Select **Kurse ausprobieren**. Try **Erste Hilfe** for free registration,
   **Rettung** for simulated checkout or **Atemschutz** for a full course.
   Use an invented address such as `gast@example.test`.
3. Select **Demo-Zugang → Demo-Redaktion öffnen**. Review the registrations
   under **Kurse**, edit a page or inspect the linked first-aid event.
   Visitors share a limited editor, operations and course administrator account.
   They cannot administer users or site-wide settings.
4. At the top of each UTC hour Docker restarts the practice site. Wait for it
   to become ready, then refresh. Sessions, uploads and edits disappear.
   A manual restart also resets the site.

Stop it from the same directory with:

```sh
docker compose -f deploy/demo.compose.yaml down
```

Keep the separate Compose project and its temporary, memory-backed database
and media mounts. The startup process requires empty storage and generates
fresh session and login secrets each time. Docker's restart policy must stay
enabled. No scheduler, production environment file, SMTP, PayPal or S3
credentials are needed. Mail and payments are simulated. The CMS container
has no external network route, so live data feeds are unavailable.

For a staff workshop, put an access-controlled HTTPS reverse proxy in front
of the loopback port and set `DEMO_ORIGIN` to the exact HTTPS origin before
starting Compose. Preserve the browser host. Use a separate hostname from
your real site. Anyone with access can edit shared content and see test data.
Do not expose an unrestricted editor to the public. Never attach a production
database or media folder. For a permanent site follow the [installation guide](QUICKSTART.md).

## Seeding and maintenance commands

Choose one starting state when initializing an installation. Use the clean
starter for real sites. Reserve the demo command for a separate test site.

Seeding inherits the image's production environment and uses the schema managed
by startup migrations. It must not force a development schema push into an
existing migrated database.
Standalone seed commands close Payload's database connections before an explicit
success/failure exit. This avoids the observed exit 139 during implicit shutdown
on Alpine ARM64, which also occurred with the original dependency versions.

- `docker compose exec app npm run seed:empty` creates clean starter structure
  without public demo content.
- `docker compose exec app env TRUSTRED_ALLOW_DEMO_CONTENT=true npm run seed`
  creates the Musterstadt demonstration content and images. It requires the
  explicit opt-in for that one command.
- `seed:user` is a development helper and is not bundled into the production
  image. Create production accounts through `/setup` or the admin panel.

`TRUSTRED_TRUST_PROXY` defaults to `false`. Set it to `true` only when a reverse
proxy in front of the container overwrites `X-Forwarded-For`; otherwise keep it
off, because the per-address form and login throttles can otherwise be bypassed
with a forged header.

For Courses, isolate the application port so only the trusted proxy can reach
it. Pass `TRUSTRED_TRUST_PROXY=true` to the app container only in this setup.
The last forwarded address must be a valid IP. Without one, or with proxy trust
off, all visitors share 20 attempts per 10 minutes per action. The application
logs `courses.shared_limit` without the address or mailbox. Busy direct sites
can exhaust that shared allowance. Create and resend also have separate limits
of five attempts per course and mailbox per hour. Accepted attempts renew each
window. SQLite stores hashed counters across restarts.

The default confirmation lifetime is 48 hours. Set
`REGISTRATION_DOUBLE_OPT_IN_TTL_HOURS` in the app environment to change it.
Keep Courses disabled in production until the mail worker is installed and
verified. Protect database backups as private participant data. Queued
messages may contain active confirmation links.

### Courses worker

Compose starts the shared worker by default. A form submission attempts up
to ten deliveries immediately. The worker handles remaining recipients and
retries even when Courses is disabled. If you already schedule the worker
externally, start only the web service and keep one scheduler active.
Review [operations](OPERATIONS.md) before upgrading. Keep the web service
and the worker on one revision. Apply migration `20261219_160000_stabilization`
before starting either on an existing site.

Publish a top-level `/datenschutz` page before opening Courses. Loss of that
page pauses new intake automatically. With operator approval, set
`TRUSTRED_INDEX_COURSES=true` to include eligible public course URLs in search
metadata and the sitemap. Leave it unset for private discovery by link.
Indexing settings do not restrict access to published pages.


Use one scheduler on the same host and local SQLite volume. Pin both services
to the same release containing the worker. Stop the worker before upgrades,
backups and restores. Only web startup should run migrations. With the source
Compose file, build the web image first using `docker compose build trustred`.

```sh
docker compose up -d
docker compose logs --tail=100 course-worker
docker compose stop course-worker
```

The last command stops dispatch after current work. Restart with
`docker compose up -d course-worker`. The process checks
for the worker migration on startup. If manually scheduling instead, run
`node scripts/course-worker.js --once` every five minutes after migrations.
A failed task returns a nonzero exit code in this mode.

Disabled mode skips course work. Form delivery retries run in all modes. **Paused still sends mail** and allows existing
participants to confirm. Test with synthetic records and an isolated SMTP
server before enabling production. Never connect a rehearsal copy to live
services. In paused mode check `/manage/courses/communication` for a heartbeat,
successful runs, backlog, oldest due mail, leases, failures and settlement
counts. Investigate a heartbeat older than ten minutes, any terminal failure
or review case and growing backlog. Agree on site-specific limits and external
alerts before opening. Monitor successful runs even if the heartbeat is fresh.

Run `npm run courses:health` in the worker container. A missing migration,
stale or future checkpoint, failed or retrying message or queue older than
ten minutes causes a nonzero exit. The probe and communication page allow
ten minutes after the 07:00 UTC reminder slot and, when retention is enabled,
the 03:00 UTC cleanup slot. A healthy heartbeat alone does not clear a missed
task. Disabled mode checks the schema and form mail backlog.
Route unhealthy service events to the operator. Inspect payment exceptions
and notification backlog separately. A healthy web process does not prove
dispatch is running.

Each cycle handles up to 200 course emails with two concurrent sends. A two-minute lease permits recovery
after interruption. A crash after SMTP acceptance but before database
acknowledgement can cause duplicate mail. Check delivery history with the
provider before retrying. Failed attempts wait 2, 4, 8, 16 and 32 minutes,
then the next scheduled cycle can retry. After six attempts a reviewer can
retry from the communication page. Demo mode permanently suppresses queued
mail. Never use it to temporarily stop delivery.

Reminders run at 07:00 UTC using the site calendar. After downtime, the worker
catches up from the recorded checkpoint one date per cycle, up to 60 days.
Only after local approval, set `TRUSTRED_COURSE_FAILURE_RETENTION=true` to
retire unleased failed mail at least 30 days old at 03:00 UTC. This clears
message content and prevents retry. Event keys and separate delivery logs
remain. The [hourly practice site](#hourly-practice-site) resets independently of this worker.

### Offline course transfer

Standalone Courses is archived. The CMS accepts a verified export only.
It cannot read a raw KV file. If no verified export exists, preserve the
source backup and defer transfer. No exporter is distributed with the CMS.

Use one approved source per target, a protected format 1 backup
or frozen snapshot and the manifest checksum recorded independently at export.
Never upload exports to the web root, the image build context or a repository.
Keep private copies of the export, reviewed mappings, SQLite backup and media
under the installation's access and retention rules. Reject provisional exports.
Keep all web and worker processes stopped during import and verification.

1. Rehearse on an isolated, migrated copy with no outbound delivery or provider
   access. Resolve the `kurse` page collision. Review each staff account and
   provision its approved CMS role separately before freezing changes. Use
   `course-viewer` for viewers and editors, `course-approver` for approvers
   and `course-admin` for admins and standalone super admins. Disable Courses
   and verify all orders and delivery leases are accounted for.
2. Save an operator-reviewed JSON array outside the export directory. Include
   each source user exactly once. Use `[]` when there are no users.
   A synthetic example follows.

   ```json
   [
     {"legacyId":"staff","role":"viewer","active":true,"cmsId":14},
     {"legacyId":"retired","role":"approver","active":false,"cmsId":null}
   ]
   ```

   An active mapping must match the normalized mailbox and existing grants.
   Require a separate review before adding `"privileged":true` for an existing
   CMS organization or super administrator. Inactive users remain historical
   actors. Check their existing CMS access separately. Import never grants
   roles, creates logins or sends invitations.
3. Run the following in a protected administrative shell with Node from
   `.nvmrc`. Set `TRUSTRED_PUBLIC_ORIGIN` to the final CMS origin for generated
   links. Use the existing SQLite **path** without the `file:` prefix. Match
   the exact configured site name and source label. In Docker, mount the
   database privately, mount the snapshot and review file read-only and use
   `node scripts/import-courses.js` or `node scripts/verify-courses.js` inside
   the matching image. Keep the container network disabled.

   ```bash
   set -- --database "$TARGET_DB" --site "$SITE_NAME" --source "$SOURCE_ID" \
     --directory "$SNAPSHOT_DIR" --checksum "$MANIFEST_SHA256" --staff "$STAFF_REVIEW"
   npm run courses:import -- "$@"
   ```

   This is a read-only check. Resolve failures in the protected inputs or
   pre-import target. Confirm source counts and capacity for the entire snapshot
   and course tables in memory. Back up the target and media consistently.
4. Only after approval, run the following against the same frozen inputs.

   ```bash
   npm run courses:import -- "$@" --apply
   npm run courses:verify -- "$@"
   ```

   Both commands must exit successfully. Keep count-only reports in the
   operator record. Check paid totals by currency, ordered waiting lists,
   outstanding jobs, notifications and provider ownership independently.
   No leases, session credentials or confirmation bodies transfer. Old course
   action links are rebuilt for the CMS. Review historical pending payments
   before activation. Imported callbacks cannot trigger a new capture.
5. An interrupted transfer rolls back the single batch. Rerun the same input.
   An identical completed import inserts zero rows. A changed snapshot,
   changed destination or missing mapping blocks reconciliation. Restore a
   clean pre-import copy for the final run. Never overwrite newer unrelated
   data. After any new CMS write or external action, freeze processing and
   reconcile forward using the [rollback procedure](COURSES_MIGRATION.md#94-rollback-and-recovery).

### Courses website cutover

Keep Courses disabled on the public host during rehearsal. Pausing intake
still exposes the catalogue. For an existing enabled installation, isolate the
upgrade until the rehearsal succeeds. Check outstanding payments before
disabling features. Do not interrupt a needed callback or worker.

1. Back up the database and media. Migrate through `20261219_160000_stabilization`
   before serving the new application. The earlier `20261219_140000_course_website`
   migration adds the event reference and both page and page-version block
   tables. Stabilization adds worker run history, registration disclosure
   versions and form deliveries. To roll back, use the matching code and
   backup with the [reconciliation procedure](COURSES_MIGRATION.md#phase-8--import-and-reconcile).
2. Inventory published pages, drafts, navigation and hard-coded links under
   `/kurse`. Move an existing page tree to an agreed free slug and update its
   links before enabling Courses. Reserve `aktion`, `bestaetigen`,
   `bestaetigung-erneut-senden`, `paypal` and `zahlung` under the catalogue.
3. Review the home page and optionally insert **Kursliste**. Check availability
   and manual ordering in preview. Link events only to active courses. Remove
   event links before deleting a course. Publish approved `/impressum` and
   `/datenschutz` pages and check the footer and registration form anonymously.
4. Give each operator the [CMS routes](API.md#public-course-pages). Replace old
   bookmarks, forms, email links, provider settings and monitoring. Probe
   `/health` for the process and check worker checkpoints separately. Test
   `/kurse` when enabled. Never use a payment callback as a probe.
5. Freeze standalone intake. Reconcile or expire every in-flight checkout on
   its original host. Never forward sessions, payment callbacks or old tokens.
   After reconciliation and the cutover rehearsal, retire the old service,
   worker and proxy rules. Require fresh CMS logins and confirmation links.

### PayPal checkout and recovery

**Free courses only in production.** This build blocks live order creation
and capture even with live credentials. Existing live orders can be looked up
for reconciliation. Review any approved but uncaptured orders before cutover.
Leave sandbox credentials unset on real sites. Lifting the block requires a
separate reviewed change after the authorized sandbox exercise.

1. Keep new payments off while upgrading. Stop the previous worker, back up
   the database and run migrations through `20261219_160000_stabilization`
   before starting the matching worker. Missing historical provider bindings
   need review. Never invent a capture request ID.
2. With separate authorization, supply server-only configuration to both web
   and worker. Sandbox uses `PAYPAL_SANDBOX_CLIENT_ID` and
   `PAYPAL_SANDBOX_CLIENT_SECRET`. Live uses `PAYPAL_LIVE_CLIENT_ID` and
   `PAYPAL_LIVE_CLIENT_SECRET`. Keep access to the original merchant account
   for outstanding orders. Never put credentials into course data, browser
   configuration, logs or support messages.
3. At `/manage/settings/courses`, a CMS settings administrator selects the
   environment, default currency, optional staff notification mailbox and
   whether to allow sandbox payments on an isolated test host. Live lookups
   require an HTTPS public origin. Check merchant support against
   [PayPal currency codes](https://developer.paypal.com/api/rest/reference/currency-codes/).
   This implementation uses cents and excludes HUF, JPY and TWD.
4. Keep `/kurse/paypal/return` and `/kurse/paypal/cancel` reachable on
   `TRUSTRED_PUBLIC_ORIGIN`. Redact query strings in proxy and monitoring logs.
   Before enabling real payments in a future build, separately authorize and
   verify sandbox approval, return, cancellation and interrupted recovery
   on the isolated test host. Never point
   a test or restored copy at live services.
5. Turn off new payments independently to pause checkout. Keep Courses paused
   or open, callbacks reachable and one worker running. Each five-minute cycle
   checks up to 20 due payments. A checkout lasts one hour. Uncertain captures
   remain reserved past expiry. Never start a second order to clear a pending one.

At `/manage/courses/payments`, reviewers can search and look up a provider
order without initiating a charge. Lookup can finish a verified registration.
Course administrators can claim a case, record a resolution with a reference
to evidence, or reopen a reviewed case. This does not cancel a registration or
refund money. An interrupted order with no provider ID or contradictory
evidence remains blocked for separate investigation with the provider.

Compare gross locally booked captures against paid registrations by provider,
environment and currency. Compare the unfiltered CSV to the corresponding
registrations. CSV v2 keeps totals separate by course, environment and currency.
Check the actual provider report separately, including reversals, refunds,
late observations and unmatched captures. Do not treat a zero local difference
as proof that all remote payments were accounted for.

## Troubleshooting

Show recent logs:

```bash
docker compose logs --tail=200 app
```

Common causes:

- `permission denied` below `/app/data` or `/app/media`: restore ownership to UID
  and GID `1001`
- startup or login failures after moving the instance: restore the original
  `PAYLOAD_SECRET`
- database startup failure: verify `DATABASE_URL` and available disk space
- failed media uploads: verify proxy request limits, media-directory ownership, or
  S3 credentials
- container unavailable through the domain: verify DNS, TLS, proxy headers, and
  that the app listens on `127.0.0.1:3000`

## Security checklist

- use a unique, backed-up `PAYLOAD_SECRET`
- use a separate private `SETUP_TOKEN` and rotate it after setup
- configure the organization's IANA `SITE_TIMEZONE`
- expose only HTTPS through the reverse proxy
- keep `.env` readable only by administrators
- update the host, Docker Engine, proxy, and TrustRed image regularly
- keep tested off-server backups of database and media
- restrict SSH and firewall access to administrators
- review the [license](../LICENSE) before commercial deployment

## Managed operation and commercial licensing

[synit.io](https://www.synit.io/products/trustred) maintains TrustRed CMS and
offers managed hosting, deployment, updates, backups, support, and commercial
licensing.

## Courses release verification

TrustRed CMS uses rolling releases. An immutable candidate can be tested
before production approval. A candidate tag alone does not establish approval.

**Before publication** protect `main`, restrict workflow and registry writes,
and prevent replacement of `sha-<commit>` tags. Allow `latest` to move.
Configure the GitHub `production` environment to restrict deployments to
`main` and require the release owner's review. Verify these protections in
the host settings. Declaring an environment in YAML alone cannot enforce them.

1. Verify the source revision, review the schema upgrade and identify the
   previous digest and matching backup. CMS release checks use a synthetic
   snapshot and require no change to the archived repository.
2. Run **CI (main)** manually on `main` with **publish** selected only after
   candidate publication approval. Other runs only test. The workflow builds
   and smoke-tests one image, pushes `sha-<commit>` and verifies the registry
   digest. Save `candidate.json` from the successful run. Record the numeric
   run ID. The candidate workflow never moves `latest`.
3. Match the candidate manifest to the source, migration and registry digest.
   Pull by digest to a clean host. Follow the [transfer rehearsal](DEVELOPMENT.md#rolling-candidate-transfer)
   and [restore procedure](DEVELOPMENT.md#offline-upgrade-and-restore).
   Have an operator independently repeat the rehearsal and record the
   snapshot checksum, dry run, reconciliation, repeat apply, worker checks
   and restore results. Record exceptions and deferred reviews. Stop on failure.
4. After release owner sign-off, dispatch **Promote verified CMS candidate**
   from the same `main` commit. Supply the candidate run ID, `sha256:<digest>`
   and a non-sensitive acceptance record ID (letters, digits, dots, underscores
   or hyphens, starting with a letter or digit). Check the evidence against
   the actual candidate, including the worker and import smoke results.
   CI checks the originating run, manifest and commit tag. It promotes the
   existing digest without rebuilding. If `main` advances, verify a new candidate.
5. Check `latest` against the approved digest. Archive `release.json` and
   `candidate.json` with the evidence before the workflow artifacts expire.
   Distribute the release record with the deployment instructions. A failed
   post-promotion check can leave the alias changed. Hold rollout, inspect
   registry state and use the [previous pinned digest and backup](#rollback)
   for recovery. Never infer approval from a tag alone.

Copy the [operator acceptance checklist](OPERATOR_ACCEPTANCE.md)
for each site. Record the following in the installation's release evidence
before cutover.

| Artifact | Required evidence |
| --- | --- |
| Offline handoff (legacy imports only) | Verified format 1 manifest, source revision, backup or frozen source, independent inventory and confirmed checksums |
| CMS importer | Exact release containing `scripts/import-courses.ts`, `scripts/verify-courses.ts`, `scripts/courses/` and migrations through `20261219_160000_stabilization` or later |
| Container | Tested commit and matching web and worker digest. Verify bundled importer, verifier, worker, health probe and maintenance scripts |
| Rollback | Previous image digest and independently restored matching database and media snapshot |

If a required artifact is unavailable, preserve the offline backup and postpone cutover.
Rehearse dry run, apply, verification and repeat apply in isolated storage.
Compare participant counts, unresolved obligations, currencies, environments
and exceptions with independent source evidence. Confirm that course staff
can sign in and that existing CMS access remains intact with Courses off.

Pin both services to the same `synitio/trustred-cms@sha256:<digest>` value.
For rollback, pause intake, stop both writers, preserve the failed state and
restore the matching pre-upgrade database, media and previous image together.
Keep outbound processing paused until intervening writes and provider effects
have been reconciled. The [operator procedures](API.md#retiring-duplicate-checkout-input)
also cover duplicate payment input restored from backups.
