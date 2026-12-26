# TrustRed CMS Development

This guide covers local setup, starter data, code generation, tests, and project
rules for contributors.

## Prerequisites

- Node.js version from `.nvmrc`
- npm
- Git

Use the project Node installation before running Node-based commands:

```bash
export PATH="$HOME/.nvm/versions/node/v26.15.1/bin:$PATH"
```

## Install dependencies

```bash
npm ci
```

Keep `payload` and all direct `@payloadcms/*` dependencies on the same stable
release, currently `3.97.0`. Next.js `16.5.3` and React `19.3.1` satisfy its
peer requirements.

- Payload requires GraphQL `16.x`. TypeScript-ESLint requires TypeScript below
  `6.1.0`, so the project uses `6.0.x`.
- ESLint 10 runs the Next.js, React Hooks, and TypeScript rules. Oxlint runs the
  React, import, and JSX accessibility rules. This avoids the ESLint 9 peer
  requirements in the bundled Next.js lint preset.
- npm manages the lockfile and installs dependencies in CI and Docker.
- The minimum Node.js patches are `22.23.5`, `24.22.3`, and `26.13.1` on those
  release lines. `.nvmrc` and Docker use `26.15.1`. Use runtime APIs
  available on all supported lines even though the type definitions use Node 26.

Payload 3.97 propagates database commit failures. Course commands and event
edits share a local writer queue to prevent competing SQLite transactions
on the same client. Nested event saves reuse the parent transaction.
Run `npm run test:int -- tests/int/course-events.int.spec.ts` after adapter updates.

Payload 3.90 adds an authentication field for password-reset throttling. Run the
committed migrations before serving an existing database with the new version.
The migration preserves existing users and sessions. See the
[Payload 3.90 upgrade notes](https://github.com/payloadcms/payload/releases/tag/v3.90.0)
for the related authentication and upload security changes.

After changing dependencies, update `package-lock.json` and verify a clean
installation with the same checks as CI and Docker:

```bash
npm ci --strict-peer-deps --engine-strict --strict-allow-scripts
npm ls --all
```

Dependency install scripts are explicitly reviewed through
`package.json#allowScripts`. When an approved transitive build dependency changes
version, review its installation script before updating the pinned entry.

Some transitive releases are set upstream. For example, Payload still pulls in
`body-scroll-lock@4.0.0-beta.0`, and its SQLite client pulls in the deprecated
`node-domexception`.

## Local environment

Create the environment file:

```bash
cp .env.example .env
```

Minimum development configuration:

```dotenv
DATABASE_URL=file:./data/trustred-cms.db
PAYLOAD_SECRET=replace-with-a-local-secret
SETUP_TOKEN=replace-with-a-local-setup-token
TRUSTRED_PUBLIC_ORIGIN=http://localhost:3000
TRUSTRED_TRUST_PROXY=false
SITE_TIMEZONE=Europe/Berlin
```

Start development mode:

```bash
npm run dev
```

## Local URLs

| Interface              | URL                                  |
| ---------------------- | ------------------------------------ |
| Public website         | `http://localhost:3000/`             |
| Initial setup          | `http://localhost:3000/setup`        |
| Editorial login        | `http://localhost:3000/manage/login` |
| Editorial workspace    | `http://localhost:3000/manage`       |
| Payload administration | `http://localhost:3000/admin`        |

## Starter and demo content

TrustRed provides separate initialization modes for real installations and
development demos.

### Clean starter

```bash
npm run seed:empty
```

This creates required globals, navigation, base pages, warning presets, and form
infrastructure. It does not create public demo records or bundled demo media.
Rerunning the seed command preserves saved site settings.

### Demo installation

```bash
TRUSTRED_ALLOW_DEMO_CONTENT=true npm run seed
```

Demo seeding only runs with `TRUSTRED_ALLOW_DEMO_CONTENT=true`, so a production
shell cannot create demonstration content by accident.

This creates the fictional **Freiwillige Feuerwehr Musterstadt** environment,
including pages, news, events, operations, vehicles, crew profiles, FAQs, forms,
warning presets, media, and bundled demo images.

Demo content is intentionally separate from database migrations. Migrations must
not silently introduce customer-facing demo content.

The editorial **Demo Daten löschen** action removes known demo records and
unreferenced demo media. It preserves all existing pages and site settings,
including edits to seeded pages and organization/contact details. Missing base
pages and forms are restored; use an explicit edit to reset existing content.

Run `npm run migrate` before either seed command on a new or upgraded database.
The source runner uses `src/migrations/index.ts`; the Docker image runs the same
logic against its bundled migration index. Existing databases created by
Payload's development schema push skip the baseline and continue with additive
migrations without an interactive prompt.

### Development user

```bash
npm run seed:user
```

Required input:

```dotenv
TRUSTRED_EDITOR_EMAIL=editor@example.com
TRUSTRED_EDITOR_PASSWORD=a-development-password-with-12-characters
```

The script refuses to run without both values, rejects passwords shorter than 12
characters or well-known defaults, and is not part of the production image.
`seed:user` and all example credentials are for local development only. Never use
development credentials on an internet-facing installation.

## Common commands

```bash
npm run dev
npm run build
npm run lint
npm run audit:dependencies
npm test
npm run test:int
npm run test:e2e
npm run generate:types
npm run generate:importmap
npm run migrate
npm run seed
npm run seed:empty
npm run seed:user
npm run verify:starter
```

## Code generation

- Run `npm run generate:types` after Payload schema changes.
- Run `npm run generate:importmap` after adding or changing Payload admin
  components.
- Import project document types from `src/payload-types.ts`.
- Commit a Payload migration for every schema change. CI verifies generated types
  and the import map are current.

## Payload safety rules

- When passing a user to the Payload Local API, set `overrideAccess: false`.
- Pass `req` to nested Payload operations inside hooks so they share the original
  transaction.
- Use hook context flags when nested writes could trigger the same hook again.
- Keep access restrictive by default and verify roles when changing protected
  collections or globals.

## Verification

### Comparing CI runs

Open the **Summary** tab of a `CI (main)` run. Each job that runs appends a row
to the summary and logs the same values in **Summarize runner usage**. Compare
the same job and workload across runs. Documentation-only pull requests run
fewer checks than pushes to `main`.

- **CPU time (s)** sums busy time across all cores, so it can exceed elapsed time.
- **Peak RAM (MiB)** is the largest sample of Linux total minus available memory,
  taken once a second. Short spikes can be missed.
- **Elapsed (s)** covers the first measurement before checkout through the
  reporting step. It excludes queue time, runner setup and post-job cleanup.

The measurements include the entire hosted runner, including Docker and
background services. A failed check still triggers the report. An interrupted
job may have no summary. Measurement failures do not block CI.

### Local checks

```bash
npx tsc --noEmit
npm run lint
npm run test:int
npm run build
```

Run `npm test` for the complete integration and browser test suite. The combined
script uses npm throughout so it reuses the dependencies installed by `npm ci`.

The 2026-10-04 refresh updated 20 direct dependencies and compatible transitive
packages. Verification passed strict peer/engine installation, `npm ls --all`,
TypeScript, lint, stable generated types/import map, 34 unit/integration tests,
six Chromium tests, production and Docker builds, and migration retry/rollback
with existing users and sessions. An Alpine ARM64 container passed all three
seed commands, demo rendering, login cookies, media upload/resizing/delivery,
unsafe SVG rejection, invalid seed-password account preservation, and Docker
health checks. Validation used disposable databases and containers.

Vitest runs TypeScript tests in Node and uses jsdom for `.spec.tsx` component
tests. Use `npm run test:int -- tests/int/course-events.int.spec.ts` for one
file or `npm run test:int -- --project=dom` for the component suite. Run the
full suite before submitting. Vitest caps parallelism at five workers because
some tests launch additional processes. Use `--maxWorkers=2` after `--` for
less memory use. Payload prints warnings and errors during Vitest runs.
Vitest and its child processes skip Payload telemetry and automatic type
generation so delivery workers can exit after cleanup. After a schema change,
run `npm run generate:types` as usual. CI checks the generated files separately.

Both suites use dedicated temporary SQLite databases. Playwright
workers inherit one dedicated suite database through `TRUSTRED_E2E_DATABASE_URL`.
Neither test runner reuses `DATABASE_URL` from `.env`. Tests include deterministic
query-count checks for feed rendering instead of machine-dependent timing limits.
Upload fixtures disable S3 so they cannot write to configured external storage.
Server-side upload checks use Vitest's Node environment, matching Payload's
native Buffer and Sharp runtime rather than jsdom's typed-array realm.

`npm run audit:dependencies` fails for high or critical advisories and for audit
service errors. Run it separately from CI so service failures do not block
other checks. The deprecated esbuild loader pulled in by the SQLite adapter
still has a moderate development-server advisory. Do not expose the loader's
development server or use a forced audit fix to replace its toolchain.

Keep Payload packages on the same version: their exact peer requirements prevent
updating the SEO plugin independently. Keep GraphQL on the supported 16.x line
until the Payload and graphql-scalars peer ranges permit GraphQL 17.

The root `cross-spawn` override stays within the 7.x ranges requested by its
consumers. The narrower `@lexical/headless` → `happy-dom` override uses a patched
major version intentionally. Recheck both overrides on dependency upgrades and
remove them once upstream dependency ranges and the resolved lockfile carry
patched versions. Exercise the Payload editor and server-side rich-text
conversion when changing its DOM dependency.

Install the pinned Chromium browser once and repeat after Playwright upgrades.
Run the end-to-end suite when changing frontend routes, authentication, setup,
or editorial workflows.

```bash
npx playwright install --no-shell chromium
npm run test:e2e
```

For offline installer changes, `npm run test:installer` runs the two Chromium
checks against local files without starting Next.js or seeding a database.
The full suite still includes them. It uses one worker because the CMS tests
change settings in a shared database.

## Project website

Edit `website/index.md`, `website/product.md`, `website/project.md` and
`website/download.md` for the German public site. Maintain the German
guides, changelog, contribution guide and license explanation in `website/docs/`.
Update them alongside changes to the corresponding engineering documents in
`docs/` and the repository root. The full license in `LICENSE` remains authoritative.
The offline assistant comes from `deploy/installer.html` at promotion time. To publish another guide, add its source, route,
navigation label and group to the explicit list in `website/build.ts`. Unlisted
Markdown stays private to the checkout or repository.

Use ordinary Markdown links between source files. The builder resolves them
relative to the project path and checks section links. Use two horizontal
rules in the homepage source to separate the introduction, task list and
project background. The common template is `website/layout.html` and the
responsive styles are in `website/site.css`.

With the project Node version and dependencies installed, run:

```sh
npm run pages:build
```

Open `out/pages/index.html` in your browser. The preview builds static pages
without network access. The three release downloads are attached separately
by CI. Keep generated output out of source control. The build runs on pull
requests and pushes. The [Pages deployment procedure](DEPLOYMENT.md#project-website-and-public-installer-downloads)
covers publishing and recovery.

## Docker development

Build the local image:

```bash
npm run docker:build
```

Production operation belongs in the [self-hosting guide](DEPLOYMENT.md).

## Related documentation

- [Architecture](ARCHITECTURE.md)
- [Self-hosting](DEPLOYMENT.md)
- [Frontend design guide](DESIGN_GUIDE.md)
- [Project README](../README.md)

### Isolated Courses demo

For the complete site, use the [hourly practice site](DEPLOYMENT.md#hourly-practice-site).
It seeds the site, course block, linked event, sample registrations and
a shared workspace on every container start. The image smoke test runs
`bash tests/docker/demo.sh` with `CANDIDATE_IMAGE` set to the local image ID.
The following developer workflow resets course records only.

Use a fresh disposable working copy with no real provider or SMTP configuration.
Export the normal local CMS settings and the values below in the same shell.
Keep the database separate from any CMS that serves actual visitors. The
default schedule resets on the hour. A fixed UTC hour and minute such as `0 3 * * *` still selects a daily reset.

```bash
export DEMO_MODE=true NODE_ENV=development
export TRUSTRED_PUBLIC_ORIGIN=http://localhost:3000
export DATABASE_URL="file:$(mktemp -d)/trustred-course-demo.sqlite"
export DEMO_MODE_RESET_CRON='0 * * * *'
npm run migrate
npm run courses:demo -- seed
npm run dev
```

Seed before first setup. Use `demo@example.test` for the synthetic administrator
and only `@example.test` addresses for participants and other demo accounts.
The login shortcut fills the address only. The worker runs scheduled resets
when enabled. Use `npm run courses:demo -- add` for more examples.
`npm run courses:demo -- reset` replaces course records in the marked demo.
It preserves users, site pages and media, and refuses production, wrong
filenames, imported rows, real payments or linked events. Use an ordinary
non-demo database for all migration tests.

### Transfer tests

`npm run test:int -- tests/int/course-import.int.spec.ts tests/unit/course-mapping.spec.ts`
builds a disposable export, checks the CLI and restores a pre-import backup.
`npm run test:int -- tests/int/course-load.int.spec.ts --silent=false` reports a
small concurrent sample. Set `TRUSTRED_COURSE_LOAD_PAIRS` to an integer from
1 through 100 to change the number of free and simulated paid submission pairs.
The default is eight pairs. The sample also races two last-seat decisions and
runs the worker. Latency includes the expected conflict. Recovery time measures
a second worker cycle in the same process. Run
`npm run test:int -- tests/int/course-recovery.int.spec.ts` to exercise a
disposable database and media restore with retained changes from one writer.

Use the [deployment procedure](DEPLOYMENT.md#offline-course-transfer)
for an authorized installation.

### Testing the Courses worker

Use a migrated, isolated database and a local SMTP test server. In paused
mode run `npm run courses:worker -- --once` twice to check that completed
messages stay delivered across restarts. Omit `--once` to run continuously.
See [worker operation](DEPLOYMENT.md#courses-worker) for safety and schedules.
Run `npm run test:int -- tests/int/course` for the course integration tests.

To reproduce the two-process delivery check, build the local image and run
the following from the repository root. Keep the network disabled and do
not mount any data. The test starts its own loopback SMTP server, verifies one form retry
with Courses disabled, then checks an expired Courses claim, competing
runs and delivery history after restart.

```sh
docker compose build trustred
docker run --rm -i --network none --no-healthcheck \
  -e DATABASE_URL=file:./data/worker-smoke.db \
  -e PAYLOAD_SECRET=synthetic-fixture-only-for-isolated-worker \
  -e TRUSTRED_PUBLIC_ORIGIN=http://localhost:3000 -e SETUP_TOKEN=isolated-test-only \
  "${COMPOSE_PROJECT_NAME:-trustred-cms}-trustred" \
  node --input-type=module-typescript < tests/docker/course-worker.ts
```

## Browser regression checks

Use the pinned Node version and a disposable checkout with synthetic data,
no live integrations and port 3000 available. Install the Playwright browsers
for Chromium, Firefox and WebKit. Each invocation seeds an isolated SQLite
database. Run projects separately. A combined invocation reuses the database
across profiles, even with one worker. The registration scenario enables
local SMTP and leaves queued mail, which changes later SMTP and course settings tests.

```sh
export TRUSTRED_BROWSER_MATRIX=true
for project in chromium firefox webkit mobile-chrome mobile-webkit
do
  npm run test:e2e -- --project="$project" --workers=1 --reporter=list --timeout=60000 || exit 1
done
```

The mobile profiles emulate Pixel 7 and iPhone 13. Record physical devices,
assistive technology and real provider journeys separately. For failure drills
see [operations](OPERATIONS.md) and [deployment](DEPLOYMENT.md).

## Offline upgrade and restore

Run [the Docker rehearsal](../tests/docker/course-upgrade.ts) from the CMS
root on a disposable machine. Set `PREVIOUS_IMAGE` to an image built from
`7936e24` and `CANDIDATE_IMAGE` to the exact image under test. Both images
must already be available locally. The fixture checks the December 5 baseline
and the December 19 stabilization migration. Update those assertions for later
releases. The images run as UID 1001. Give that user write access to the
disposable directories on Linux. Never substitute live storage.

```sh
set -eu
: "${PREVIOUS_IMAGE:?Select the baseline image}"
: "${CANDIDATE_IMAGE:?Select the tested image}"
root=$(mktemp -d)
mkdir -p "$root/baseline/data" "$root/baseline/media"
rehearse_cms_image() {
  docker run --pull=never --rm -i --network none --no-healthcheck \
    --mount "type=bind,src=$root/$1/data,dst=/app/data" \
    --mount "type=bind,src=$root/$1/media,dst=/app/media" \
    -e REHEARSAL="$1" -e DATABASE_URL=file:./data/upgrade-fixture.db \
    -e PAYLOAD_SECRET=synthetic-local-offline-upgrade-fixture \
    -e SETUP_TOKEN=isolated-test-only -e TRUSTRED_RUN_MIGRATIONS=false \
    -e TRUSTRED_PUBLIC_ORIGIN=http://127.0.0.1:3000 \
    "$2" node --input-type=module-typescript < tests/docker/course-upgrade.ts
}
rehearse_cms_image baseline "$PREVIOUS_IMAGE"
tar -czf "$root/stopped.tgz" -C "$root/baseline" data media
for phase in upgrade restore
do
  mkdir "$root/$phase"
  tar -xzf "$root/stopped.tgz" -C "$root/$phase"
done
rehearse_cms_image upgrade "$CANDIDATE_IMAGE"
rehearse_cms_image restore "$PREVIOUS_IMAGE"
```

Record image identifiers, timing, verification output and exceptions. Stop if a
check fails. Keep outbound processing disabled. The fixture tests a stored role,
anonymous access denial, public records, a media file and both health routes.
Verify authenticated workflows separately. Remove the disposable directory
after checking the evidence. See [rollback](DEPLOYMENT.md#rollback).

## Rolling candidate transfer

Use the CMS checkout at the tested commit, the Node.js runtime from
`.nvmrc`, Bash and Docker. Match the candidate digest to `candidate.json`.

```bash
export CANDIDATE_IMAGE="synitio/trustred-cms@${DIGEST:?Use the full candidate sha256 digest}"
docker pull "$CANDIDATE_IMAGE"
bash tests/docker/course-transfer.sh
```

The [transfer check](../tests/docker/course-transfer.sh) writes a deterministic
format 1 snapshot from [synthetic records](../tests/fixtures/course-export.ts). The
[container probe](../tests/docker/course-transfer.ts) runs without networking
or host volumes. Expect 14 source records, 15 mapped rows, two registrations,
one payment and zero inserts on repeat. Retain the reported checksum and
counts with the [release evidence](DEPLOYMENT.md#courses-release-verification).
Repeat the stopped backup and restore rehearsal separately. The source fixture
cannot establish independent operator acceptance.
