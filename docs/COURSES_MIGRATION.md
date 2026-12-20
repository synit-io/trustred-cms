# TrustRed Courses migration into TrustRed CMS

**Status — Phases 0–9 have repository changes and synthetic test evidence. CMS release and installation cutovers remain pending.** Per-installation backup and
custody checks, authorized PayPal sandbox journeys and provider reconciliation remain open. No customer export or production change has been performed.

**Release scope.** Production registration is limited to free courses. Live
order creation and capture are blocked pending separate payment verification.
Use the [rolling release procedure](DEPLOYMENT.md#courses-release-verification)
before scheduling cutover. Standalone Courses is archived. The CMS accepts
independently verified format 1 snapshots only. No exporter is included.
If only a raw KV backup exists, preserve it and defer transfer. The earlier
standalone tasks below document local experiments outside the archived release.

**Current implementation (local candidate, 2026-12-19).** Use the [operator guide](COURSES.md) and [release requirements](DEPLOYMENT.md) for current behavior. Earlier proposals below retain their original scope and evidence. The standalone service is deprecated. CMS accounts and grants replace standalone staff sessions. Reissue participant links. Replace iframe embeds with the CMS course block on CMS pages and direct links to `/kurse` or `/kurse/<slug>` elsewhere. Legacy APIs and redirects are outside scope. The local candidate requires the stabilization migration, a matching worker and a published privacy notice before intake. Use the versioned export contract in [API](API.md). Verify snapshot provenance independently before cutover.

The review covers TrustRed Courses `e0fdbbc` and TrustRed CMS `7936e24`.
Paths beginning with `Courses/` refer to the separate `trustred-courses` checkout including the Phase 0 additions to that revision.
Other paths are relative to this repository. Proposed files and routes may not exist yet.

**Outcome.** An organization can publish courses, take free and paid registrations,
review participants, send updates, report revenue and recover failed operations in
one self-hosted CMS. It can also run the existing website with Courses disabled.
The production application must have no dependency on Deno, Deno KV, Deno Deploy or Deno.cron.

**Scope decision — self-hosted installations only.** Standalone TrustRed Courses will
reach end of life and end of support at cutover. This is a breaking replacement.
Carry forward business data through a one-time offline export. Do not build managed
KV access, legacy API adapters, redirects, session migration or support for old links.
Resolve outstanding payment obligations before shutdown and issue fresh CMS confirmation
links for eligible imported submissions. Existing CMS installations still need safe upgrades.

## How to work through this plan

Use each numbered item as a separate unit of work. Its opening paragraph gives the finding
and proposal. Tick the implementation and verification tasks independently. Record the
change reference, test results and any accepted difference beside the item. Leave a failed
check open. Each phase ends with an exit condition and a safe stopping point.
Keep customer information, tokens and credentials out of this document and test reports.

| Phase | Deliverable | Depends on | Developer days |
| --- | --- | --- | ---: |
| [0](#phase-0--preserve-the-source) | Export and reference behavior | Source access for data recovery | 2–3 |
| [1](#phase-1--build-the-foundation) | Schema, permissions, settings | 0 data contract | 3–5 |
| [2](#phase-2--manage-courses) | Course administration | 1 | 3–4 |
| [3](#phase-3--register-and-review-participants) | Free registration and decisions | 2 | 5–7 |
| [4](#phase-4--deliver-email-and-run-jobs) | Durable communication | 1–3 | 4–6 |
| [5](#phase-5--manage-participants-and-reports) | Staff workspace and exports | 3–4 | 4–6 |
| [6](#phase-6--migrate-paypal) | Checkout and settlement recovery | 3–5 | 5–8 |
| [7](#phase-7--integrate-the-website) | Public pages and new routes | 2–6 | 3–5 |
| [8](#phase-8--import-and-reconcile) | Rehearsed data migration | 0–7 | 4–6 |
| [9](#phase-9--release-and-retire) | Tested deployment and cutover | 8 | 4–6 |

The original estimate is **37–56 developer days**, roughly 8–12 working weeks for one
experienced developer. Re-estimate after the export rehearsal and payment recovery tests.
Provider access, data repair and customer coordination
can change the estimate. Start importer fixtures with phase 1. Keep all unfinished workflows
unavailable to production users until the relevant release checks pass.

## Independent review of the two applications

### TrustRed Courses

| Area and evidence in Courses | Behavior to preserve | Migration decision |
| --- | --- | --- |
| `src/app/register-routes.ts`, `lib/public_snapshot/service.ts` | German catalogue, details, seat counts, signup, confirmation, legal pages | Render in the CMS shell. Replace KV snapshots with indexed public queries and test freshness. |
| `lib/types.ts`, `lib/courses/service.ts`, `src/routes/shared/helpers.ts` | Drafts, publication, closure, price, capacity, windows, reminders and change notices | Keep a dedicated course lifecycle. Convert plain text safely. |
| `lib/registrations/service.ts` and `repository.ts` | Duplicate checks, consent, confirmation, approval, ordered waiting list, review notes | Port rules to one transactional service shared by every caller. |
| `lib/auth/`, `src/app/middleware.tsx` | Magic links, active users, session invalidation, ranked roles, origin checks | Consolidate staff identities. Issue new participant links in CMS. |
| `lib/admin/`, `lib/audit/`, `src/routes/admin/` | Dashboard, search, paged history, decisions, resend, revenue, CSV | Rebuild in the management workspace with dedicated permissions. |
| `lib/payments/` | PayPal reservation, capture, settlement, recovery and review | Retain provider identities and persist each transition in SQLite. |
| `lib/email/`, `lib/background/` | Stored messages, retries, reminders, change batches, cleanup | Reuse transport and replace Deno scheduling with a restartable worker. |
| `lib/kv/client.ts`, `lib/demo/`, `entrypoints/` | File-backed KV, Docker, demo isolation, health checks | Keep Deno only for source extraction and time-limited recovery. |

### TrustRed CMS

| Area and evidence | Existing capability | Gap and proposal |
| --- | --- | --- |
| [Architecture](ARCHITECTURE.md), [configuration](../src/payload.config.ts) | Next.js 16.4.6, Payload 3.94.2, SQLite immediate transactions, local or S3 media | Keep this stack. Prove transaction scope and contention under load. |
| [Events](../src/collections/Events.ts), [event detail](../src/app/%28frontend%29/termine/%5Bslug%5D/page.tsx) | Calendar, visibility, archive, ICS, interest link to `/mitmachen` | Add an optional course link. Preserve unlinked events. |
| [Public forms](../src/lib/trustred/public-forms.ts) | Server validation, honeypot, rate limits and restricted submissions | Reuse controls. Store registrations separately so submissions cannot bypass capacity and payment rules. |
| [Users](../src/collections/Users.ts), [role groups](../src/access/hasRole.ts), [editorial access](../src/lib/trustred/editorial.ts) | Payload sessions and separate content, operations, management and settings permissions | Split management entry from editorial access before adding course staff. |
| [Page builder](../src/lib/trustred/page-builder.ts), [site settings](../src/globals/SiteSettings.ts) | Branding, pages, feeds, forms, navigation, contact, legal content, media and consent | Add a course block and use existing site components. Preserve news, operations, crew, equipment, FAQ and warnings. |
| [SMTP](../src/lib/trustred/runtime-email-adapter.ts), [deferred email](../src/lib/trustred/deferred-email.ts) | Encrypted SMTP settings, delivery after commit, skipped delivery when unavailable | Persist course messages. Detect skipped delivery. Leave generic form behavior unchanged. |
| [Audit logging](../src/lib/trustred/audit-logging.ts), [deployment](DEPLOYMENT.md) | Operational logs, tracked migrations, setup, backups, Docker health checks | Add restricted participant history, worker health and migration tools. |

### Boundaries and decisions to confirm

One repository, one Docker image, one staff directory and one SQLite database.
The web application and shared worker run as separate processes from that image.
Payload owns storage and access rules. Next.js serves the website, management pages and
new CMS endpoints. The worker handles timed and retried operations. Only the source
exporter needs Deno. Keep the existing CMS public home, `/manage` workspace and `/admin`
maintenance interface.

| Decision | Proposed default | Resolve before |
| --- | --- | --- |
| Staff login | Use CMS login and account activation. Retire standalone magic links. | Staff onboarding in 1.4 |
| Legacy staff authority | Preserve course duties without promoting anyone to a CMS-wide role. Review users with conflicting or elevated access individually. | Import approval in 8.2 |
| Manual review before confirmation | Preserve approval and rejection. Record the staff decision separately from proof of participant email ownership. | Transition tests in 3.4 |
| Timezone | Map `APP_TIME_ZONE` to `SITE_TIMEZONE`. Resolve differences with the organization without silently moving existing CMS dates. | 2.2 and import |
| Public URLs | Use new German routes only. Resolve existing CMS slug conflicts first. | 7.1 |
| New conveniences | Slugs, featured images, event links, a course block and a payment review screen are proposed additions. Calendar aggregation stays optional. | UI scope in 2, 5 and 7 |
| Financial scope | Preserve captured amounts after rejection or cancellation. Keep refunds outside this migration and document the existing operator process. | 6.4 |
| Customer data | Confirm source, permitted operators, retention, recovery window, downtime and the standalone shutdown date per installation. | First real export and each cutover |

## Phase 0 — Preserve the source

### 0.1 Inventory each installation

- [x] Limit extraction to self-hosted, file-backed KV. No managed deployments are in scope.
- [x] Inventory the repository defaults and prove the reader against a closed synthetic database.
- [x] Rehearse the source backup on closed synthetic KV storage. Verify the original and restored files have the same digest and produce matching family inventories and checksums. See 8.3.
- [ ] For each real site, record the operator, site label, deployed revision, effective settings, host volume, backup timestamp and recovery point in its private operations record.
- [ ] **Verify** each site has a tested standalone backup or document the last recoverable instant and gap. Do not infer a production installation from the checkout.

| Inventory item | Source evidence and operator check |
| --- | --- |
| Identity | The reference checkout is `e0fdbbc`. Record the installed image or revision separately. No customer list or operator names were provided. |
| Storage | `Courses/docker-compose.yml` binds `./.data` to `/app/.data`. The self-hosting guide also shows `./data`. Resolve the actual volume and `KV_PATH` per site. The default file is `.data/aid-org-courses.kv`. |
| Local evidence | A development file and SQLite sidecars exist in this checkout. Contents were not opened. Backup freshness and ownership are unverified. Do not copy the main file alone while writes may be pending. |
| Site and callbacks | Check `APP_BASE_URL` and the old `/api/registrations/paypal/return` and `/cancel` destinations to drain in-flight orders. Configure new CMS destinations before reopening. |
| Time | `APP_TIME_ZONE` defaults to `Europe/Berlin`. `REGISTRATION_DOUBLE_OPT_IN_TTL_HOURS` defaults to 48. Check overrides without printing environment files. |
| Jobs and demo | Compare actual jobs with phase 4.3. `DEMO_MODE` defaults off. Check `DEMO_MODE_RESET_CRON` and exclude demonstration data from customer exports. |

### 0.2 Build a read-only exporter in Courses

- [x] Add standalone Deno tasks `migration:export` and `migration:verify` without app startup, admin bootstrap, cron, mail or network permissions.
- [x] Stream version 1 records with original keys, values, version stamps and stored expiration fields. Write the manifest last with source identity, revision, capture time, consistency, counts, byte sizes and SHA-256 checksums.
- [x] Classify each observed family in `Courses/lib/migration/export.ts`. Count omitted families. Reject unknown families for final exports, empty authoritative data and unsupported values.
- [x] Keep output outside the Courses checkout. Use a new private directory and files, reject overwrite, open a disposable copy and remove partial output on handled failure.
- [x] **Verify** with an independent reader and corruption tests. Both CLI tasks passed on a closed synthetic KV file. All 14 family counts matched an independent source scan. Five authoritative records were verified. Source byte equality is covered by the file test.
- [x] Verify a synthetic export omits test markers in excluded, transient and derived values, old confirmation mail bodies and pending payment tokens.
- [ ] Before handling real data, agree on authorized operators, protected storage and transfer, backup retention and disposal after acceptance. Verify each real source separately.

The historical experiment ran from the local Courses checkout.
Only use a consistent, closed standalone file. A provisional inventory is for investigating
unknown families, never an import candidate. The manifest measures exported bytes, not
database file size. Capture time is distinct from the original backup time. Embedded
expiry fields survive export. The KV scan cannot recover engine-only expiration metadata.
The verifier checks files against their manifest. Compare source counts separately and
retain a trusted manifest checksum outside the export.

### 0.3 Capture behavior before porting

- [x] Run the original tests, runtime, configuration and end-to-end checks in isolation. Record execution differences below.
- [x] Capture synthetic inputs and expected route, status, label, mail, payment and CSV outcomes in `Courses/tests/fixtures/courses_migration.json` and `migration_baseline_test.ts`.
- [x] Exercise a shared mailbox, late confirmation, archived paid course, missing optional pricing, absent historical reviewer, mixed currency, failed mail and interrupted notifications. Reuse the role, transition, timezone, payment and demo suites listed in phase 9.2.
- [x] **Verify** the original behavior and document intentional changes. Source redirects and magic-link tests are historical evidence. Target tests use CMS routes and staff login.

| Isolated check | Result |
| --- | --- |
| Source suite before additions | 113 passed at `e0fdbbc` with the workspace lockfile copied into isolation |
| `deno task test` with Phase 0 | 124 passed, including 2 baseline, 4 exporter and 5 verifier tests |
| `deno task check` | Formatting, lint and entrypoint type checks passed |
| `integration/runtime_test.ts` and `integration/compose_config_test.ts` | 7 runtime and 1 configuration test passed using the underlying Deno test commands |
| `e2e/e2e_test.ts` | 1 passed with local Deno, in-memory KV and isolated Mailpit 1.34.1. The Compose build wrapper and its pinned Mailpit 1.29 image were not used. |

Checks used a disposable verified Deno 2.9.9 binary because the registry did not provide
the Dockerfile's 2.9.7 binary. The pinned Docker image remains unverified. No external
mail or payment provider was contacted.

**Exit and pause.** The offline tooling and reference behavior are ready for development.
Require the open site-specific checks before importing any customer installation.

## Phase 1 — Build the foundation

### 1.1 Module settings and deployment modes

Existing installations should upgrade without activating new routes, jobs or navigation.

- [x] Add `src/globals/CourseSettings.ts` and register it in `src/payload.config.ts`. Restrict enablement, recipients and payment settings to authorized settings roles.
- [x] Default to disabled. Distinguish a fresh disabled installation from a paused live site. Pausing intake must preserve existing confirmations, payment recovery and outstanding obligations.
- [x] Keep schema migrations independent of activation. Never seed customer content on upgrade. Validate SMTP, public origin and worker readiness before opening registration.
- [x] **Verify** fresh and upgraded disabled sites have no visible course features, new public writes or worker requirement. Verify pausing a live site does not discard jobs.

Verified in `course-settings.int.spec.ts`, `course-migration.int.spec.ts` and
`courses.e2e.spec.ts`. Disabled sites need no worker. Pausing preserves queued work.
Disabling an open site requires pausing first and clearing outstanding obligations.
Opening checks configuration and a recent server heartbeat. Phase 4 verifies delivery
and worker recovery locally. Keep production disabled pending site checks.

### 1.2 Collections and indexes

Use native Payload IDs for relationships. Preserve source IDs with a unique source
installation and entity ID mapping so imports can be repeated without collisions.

| Collection in `src/collections/` | Required information | Integrity and query requirements |
| --- | --- | --- |
| `courses` | Title, slug, safe description, location, start/end, opening/closing, capacity, waiting-list flag, pricing type, cents, currency, reminder days, status, optional media, original creation time | Unique slug, status/start index, stale edit protection |
| `course-registrations` | Course, names, street, house number, postal code, city, email, optional phone, consent, submitted/requested/confirmed/reviewed times, status, position, reviewer, public message, internal notes, payment reference and historical payment facts | Course/status/submission order, fingerprint lookup, unique active claim shared with checkout |
| `course-reservations` | Course and participant fingerprint shared by checkout and registration | Unique course/fingerprint pair until the claim is released |
| `course-payments` | Course, optional registration, reserved registration ID and input, provider, order, request identity, expected/actual cents and currency, capture, state/version, expiry, recovery owner/time, paid time and review reason | Unique provider order and capture when present, due-state index, permit pre-registration payments |
| `course-confirmations` | Registration, normalized mailbox binding, current token digest, issued/expiry/used times and invalidation | Unique digest, one current link per registration, expiry lookup |
| `course-activity` | Entity type and ID, actor or legacy actor, action, restricted before/after details, time | Append-only history by entity/time/ID, survives referenced account removal |
| `course-email-logs` | Registration, recipient, template, subject, delivery state, attempt, time and sanitized error | Registration/time/ID index, restricted history |
| `course-email-outbox` | Message, registration, unique event identity, retry count, next attempt, owner, lease expiry, reminder or confirmation binding, terminal failure time | Due-job index and durable deduplication even after delivery |
| `course-notifications` | Committed course snapshot, changes, event type, actor, cutoff, progress cursor, recipient count and completion | Resume per event, deduplicate per recipient |

- [x] Add tracked migrations in `src/migrations/` and register in `index.ts`. Include required uniqueness, foreign keys and indexes. Use a shared reservation record or equivalent database constraint across pending payments and registrations.
- [x] Define legacy null handling, original timestamps, safe default values and ID mapping.
- [x] Reject duplicate participant claims and capture IDs in the mapping tests. Preserve separate waiting-list identities and reject unapproved account matches.
- [ ] Before importing each installation in Phase 8, report historical conflicts against these constraints. Never merge participants silently.
- [x] Keep internal records out of public relationships, REST, GraphQL, search, revision history and ordinary admin editing. Use explicit allowlists for public data.
- [x] **Verify** schema creation from empty, tracked and pre-tracking databases using the existing migration runner. Re-run safely, test constraints and compare existing CMS counts and content.

Migration `20261219_100000_add_course_foundation` adds nine private collections.
Native rows omit both IDs. Imported rows require a unique `(sourceId, legacyId)`
per collection. Keep `sourceCreatedAt` separate from CMS creation time. Leave
unknown optional dates and captures null. New courses default to free drafts.
Reject missing required facts during import. The runner now creates missing migration
tracking before recording upgrades on older databases. Synthetic repeat runs
preserved existing content and counts. See `course-migration.int.spec.ts` and
`course-schema.int.spec.ts`. Phase 7 adds the public projection while keeping collection access private.

### 1.3 Transaction and access boundary

KV checked writes previously protected multiple records. A sequence of independent
Payload calls could leave partial decisions. Implement commands in `src/lib/trustred/courses/`.

- [x] Prove that reads, conditional updates, audit rows and queued messages share one SQLite transaction. Pass the original `req` to nested operations, guard recursive hooks and use `overrideAccess: false` for user-scoped Local API calls.
- [x] Authorize commands server-side. Restrict privileged internal writes to validated commands, imports and workers. Deny direct status, payment, token and queue edits through generated endpoints.
- [x] Keep SMTP and PayPal outside write transactions. Use bounded retries only for safe conflicts. Re-read state on retry and reject stale edits.
- [x] **Verify** injected failures after each write roll back the whole command. Exercise concurrent requests with separate connections and check that unauthorized routes cannot bypass commands.

`course-transactions.int.spec.ts` exercises a representative revision check,
activity and outbox writes, rollback, concurrent writers and stale grants.
`withCourseTransaction` retries only lock acquisition and reloads permissions.
Phase 2 applies the revision check to edits, archiving and deletion. Local SQLite files
use write-ahead logging after a competing writer reproduced a commit failure
in rollback journal mode. Follow the [backup instructions](DEPLOYMENT.md#backups).

### 1.4 Identity and permissions

The CMS login and layout check editorial access. Expanding `anyEditorial` would also
expose unpublished content through [public read rules](../src/access/publicReadAccess.ts).
Add a management entry permission and dedicated course capabilities in `src/access/courses.ts`.

| Source identity | CMS capability | Must remain restricted |
| --- | --- | --- |
| `viewer`, `editor` | `course-viewer` for dashboard, registrations and permitted history | No export, decision, course editing or content access |
| `approver` | `course-approver` adds review, resend and CSV | No course settings or account administration |
| `admin` | `course-admin` adds course lifecycle and scoped course access management | No unrelated CMS roles, credentials or deletion of shared accounts |
| `super_admin` | Course administration plus individually reviewed privileged duties | No automatic CMS super-admin grant |
| CMS `organization-admin`, `super-admin` | Course administration under existing account policies | Preserve CMS restrictions on super-admin changes |
| CMS `editor`, `operations`, `support` | Existing permissions only unless explicitly assigned course access | No participant information through event links or previews |

- [x] Update `Users.ts`, login, `requireEditorialContext`, protected layout, landing route, dashboard and `ManageNavigation`. Keep course-only users out of Payload maintenance and unrelated collections.
- [x] Provide limited invitations and course role revocation. Protect initial administrators, self-removal and elevated accounts. Remove a course grant without deleting a shared user. Record this change from legacy account deletion.
- [x] Match normalized email for grants, preserve reviewer identifiers and test CMS activation with synthetic mail. Recheck permissions after suspension and role changes.
- [x] Reject mismatched CMS IDs, unapproved privileged grants and login mappings for inactive actors in the offline importer.
- [ ] Review each installation’s legacy email matches and disabled accounts before transfer.
- [ ] Verify CMS account activation and revocation with staff before retiring standalone login.
- [x] **Verify** role capabilities for anonymous, inactive, individual and mixed roles. Exercise the management page, staff action, REST, GraphQL and Local API restrictions. Check drafts, warnings, settings, media and form submissions.
- [x] Restore the course staff directory at `/manage/courses#einstellungen`. Show 25 explicit grants per page with email and highest course role. Exclude protected CMS administrators and accounts without course access.
- [x] Repeat the 11-case permission matrix for the overview, courses, participant and waiting lists, delivery history, service health, payment review, CSV, scoped grants and denied staff changes.

`course-staff.int.spec.ts` and `courses.e2e.spec.ts` cover scoped grants,
activation, login, landing and revocation. A shared account keeps its other roles.
Revoking the last grant clears sessions and leaves a `course-inactive` account.
Only CMS settings administrators can change a course administrator grant.
The GraphQL schema test exposed a pre-existing duplicate `Form` type. The page
block now uses `PageFormBlock` and keeps its stored slug.

**Phase 1 checks** on Node v26.15.1

- [x] Regenerate Payload types and verify the import map is unchanged.
- [x] Pass TypeScript, lint, 87 Vitest tests, seven Playwright tests and the production build.
- [x] Check the packaged migration and worker in Docker with an isolated database (Phase 4).

**Exit and pause.** Run the common checks below. Keep the module disabled and retain
the additive schema if a feature must be rolled back. Do not drop imported records.

## Phase 2 — Manage courses

### 2.1 Lifecycle and administration

The event editor cannot represent registration rules. Build dedicated list, detail,
create and edit pages under `src/app/(frontend)/manage/(protected)/courses/`.

- [x] Implement `/manage/courses/new`, `/manage/courses/[id]` and `/manage/courses/[id]/edit`. Reuse CMS controls and media selection. Protect updates against stale submissions.
- [x] Preserve `draft`, `active` and `archived` as one lifecycle. Closing archives the course. Keep participant records and payment history. Do not silently cancel individual registrations.
- [x] Permit deletion only when no registrations or payment references exist. Check reservations and perform deletion atomically. Block deletion in demo mode.
- [x] Check linked events inside the delete transaction. Phase 7 tests simultaneous linking and deletion in `course-events.int.spec.ts`.
- [x] **Verify** simultaneous deletion and signup or checkout cannot create an orphan. Check draft visibility, repeated closure and stale edits against `registration_integrity_test.ts` and `course_notification_events_test.ts`.

[Lifecycle commands](../src/lib/trustred/courses/lifecycle.ts) recheck the actor
and revision inside an immediate SQLite transaction. Course administrators can
edit. Other course staff can read the catalogue, including drafts. Public collection reads
remain disabled. `DEMO_MODE=true` prevents deletion. Only an empty course can be
deleted. Its recipientless notifications are removed and its activity retained.

The unreleased foundation migration and development schema now reserve deleted
course IDs with SQLite `AUTOINCREMENT` so old forms cannot target a replacement.
A database that already ran the earlier development migration needs a schema
upgrade before relying on this protection. Re-running that migration alone
does not change an existing table.

`course-lifecycle.int.spec.ts` exercised both outcomes of a deletion race using
synthetic signup and checkout writes, stale edits, repeated closure and ID reuse.
`courses.e2e.spec.ts` verified viewer restrictions, draft creation, edits,
validation recovery, closure and deletion. Phase 3 exercised the free registration command during deletion.
Repeat with the paid checkout command in Phase 6.

### 2.2 Course validation and time

The source editor requires both window dates although historic records can contain
nulls. The CMS time parser checks nonexistent local times. Courses also rejects
ambiguous times when clocks move back.

- [x] Validate nonempty title, description and location, end after start, opening before closing, closing no later than start, integer capacity ≥ 1 and optional reminder days 1–60. Read historical open-ended windows without inventing dates.
- [x] Preserve null window dates in the Phase 8 importer and compare them to the synthetic source export.
- [x] Store UTC instants. Use the site zone for editing, display, date filtering and reminder dates. Add strict ambiguity handling for Courses without changing other editors unexpectedly.
- [x] Normalize free pricing to empty fee fields. For paid courses accept the legacy decimal separator, enforce positive integer cents after conversion and uppercase three-letter currency, default EUR.
- [x] Check provider currency support before checkout in Phase 6. The CMS accepts supported two-decimal currencies only.
- [x] **Verify** exact opening, closing and start boundaries, both daylight-saving changes, legacy nulls, invalid fees, price changes and local date filters using `timezone_test.ts` and `course_pricing_test.ts`.

[Validation](../src/lib/trustred/courses/validation.ts) requires both window dates
for staff saves. The opening and closing instants are inclusive. Start always
ends eligibility. A missing historical bound imposes no restriction on that side.
`course-validation.spec.ts` covers clock changes, local calendar days, reminder
dates, UTF-8 limits and pricing. Comma and dot decimals are accepted. Fractional
cents are rejected to avoid rounding the charge. The existing CMS time parser
is unchanged. `course-lifecycle.int.spec.ts` verifies that making a course free
preserves prior payment amounts.

### 2.3 Availability and changes

Only approved registrations occupy seats. Price edits and closure must preserve
existing obligations. Compute availability with indexed counts before adding a cache.

- [x] Implement approved counts, remaining seats floored at zero, waiting-list availability and course totals. Warn on capacity below existing approvals and preserve those approvals.
- [x] Queue one durable event with the committed snapshot for location, start or end changes and one cancellation event on archival. Avoid duplicate notices on repeated saves. Record the actor and change together.
- [x] **Verify** seat counts after approval, promotion, cancellation and archive. Compare source snapshots with direct queries and test a large catalogue without per-course participant scans.

[Staff queries](../src/lib/trustred/courses/queries.ts) use one grouped query per
page of 25 courses. `course-queries.int.spec.ts` compares approved counts with
direct queries, exercises status changes using fixtures and checks the SQLite
index plan for 1,000 courses. The waiting-list indicator describes course rules.
The site intake switch remains separate. No participant details enter this query.

`course-lifecycle.int.spec.ts` verifies committed snapshots, actor attribution,
duplicate suppression and rollback of both activity and course changes if the
notification write fails. Archival takes precedence over a simultaneous critical
edit. No worker sends these notifications in Phase 2.

**Phase 2 checks** on Node v26.15.1

- [x] Regenerate Payload types and the import map. Both match Phase 1.
- [x] Pass TypeScript, lint, 103 Vitest tests across 22 files, eight Chromium tests without retries and the production build.
- [x] Compare the CMS behavior with the standalone integrity, notification, pricing, time and summary fixtures. The standalone runtime was not changed.

**Exit and pause.** Staff can manage courses in isolation. Keep registration closed and
notification dispatch paused outside tests. Retain the schema and course records.

## Phase 3 — Register and review participants

### 3.1 Intake and abuse protection

The source uses persistent limits and a peer address. CMS [address resolution](../src/lib/trustred/client-address.ts)
can return a shared unknown address and its [limiter](../src/lib/trustred/rate-limit.ts)
is process-local. Resolve that difference before exposing forms.

- [x] Add a German registration form with names, street, house number, postal code, city, email, optional phone and affirmative consent. Validate on the server and reject client-supplied status, price and payment facts.
- [x] Preserve the 64 KiB request limit. Cap course ID, each name and city at 100 characters, street at 200, house number at 30, postal code at 20, mailbox at 254 and phone at 50. Port single-mailbox parsing, honeypot and safe validation responses.
- [x] Share registration limits between free and paid forms, including after a price change. Keep resend independent. Apply limits of 5 per course/mailbox per hour and 20 per address per 10 minutes. Use persistent counters for equivalent cross-process behavior. Enforce trusted proxy configuration, exact origin on staff writes, safe redirects and redacted request logging.
- [x] **Verify** simulated direct and proxied requests, missing or forged forwarding headers, restarts, oversized bodies, mailbox aliases and malformed consent. Make a missing trustworthy address visible to operators and prevent an unthrottled fallback.

[Public forms](../src/app/%28frontend%29/kurse/) and [request validation](../src/lib/trustred/courses/intake.ts)
accept only the expected URL-encoded fields. The new `course_rate_limits` table
uses atomic SQLite updates and hashed counters. Free and paid forms consume
the same registration counters. The sixth mixed attempt for one course and mailbox
was accepted before the fix and is now refused.
`course-intake.int.spec.ts` covers the limits, streaming bodies, proxy trust,
invalid mailboxes, aliases, consent, honeypot, disabled mode and redirects.
A separate Node process rejected attempt six after the first process exited.
Without a trusted address, visitors share the address limit and the operator
gets a `courses.shared_limit` warning. See [deployment guidance](DEPLOYMENT.md).
Course staff writes require the configured origin. Browser tests include settings
requests with missing and mismatched origins.

- [x] Exercise the Caddy example with a loopback upstream and no external network. Caddy 2.11.9 replaced supplied forwarding values with the local address, host and scheme. Validate the example Compose configuration binds only the web port to loopback, shares SQLite and starts the worker after web readiness.
- [ ] At deployment, verify the real proxy overwrites forwarding headers and prevents direct access to the application port, or explicitly accept the shared limit.

### 3.2 Eligibility and duplicate prevention

Submission, payment and approval have different eligibility rules. A payment alone
does not reserve a place.

- [x] Accept new intake only for active courses before start, at or after opening and through closing. Reject a full course without a waiting list.
- [x] Match the original normalized course, email, names, street, house number, postal code, city and phone. Trim, lowercase and collapse whitespace as the source does. Preserve duplicate behavior across terminal statuses.
- [x] Atomically claim the fingerprint, store the free submission, consent and timestamps, create confirmation and audit rows and queue the first email. Use the shared course reservation constraint.
- [x] **Verify** two identical submissions produce one record and one message. Two people sharing a mailbox can register. A price or availability change before commit cannot bypass validation.

[Registration commands](../src/lib/trustred/courses/registration.ts) check module
mode, price, dates, status and approved seats inside the SQLite write lock.
`course-registration.int.spec.ts` covers simultaneous duplicates, shared email,
terminal claims, full courses, repricing, window closure and deletion. An injected
audit failure rolls back the reservation, registration, link and queued message.

- [x] In Phase 6, use `registrationFingerprint` and the same reservation in checkout. Race free signup against the actual paid command.

### 3.3 Confirmation and reissue

A confirmation is a single-use link bound to a submission. Reissue must never
create a second registration or restart checkout.

- [x] Store a digest, current-link reference, normalized email binding, expiry and consumption time. Preserve the source lifetime, 48 hours by default. Restrict pending message content containing actionable links.
- [x] Consume the current valid link atomically. For active courses use `waitlisted` only when full with waiting list enabled, otherwise `pending_review`. Do not reapply the new-intake window. Preserve paid confirmation on an inactive course for review. Reject inactive unpaid confirmation.
- [x] On reissue match up to 20 eligible unconfirmed submissions for the course and mailbox, enforce the 60-second cooldown, rotate each current link and suppress obsolete queued mail. Return the same public response whether a match exists or not.
- [x] **Verify** expired, used, replaced and concurrent links, mailbox mismatch, closure after payment, a full course after submission and reissue after a paid link expires. Confirm one receipt and no extra charge.

[Confirmation mail](../src/lib/trustred/courses/confirmation-mail.ts) keeps the
actionable URL in the restricted outbox. The link uses a fragment and requires
JavaScript plus an explicit click. Reissue and consumption clear obsolete queued
message bodies. `course-registration.int.spec.ts` covers the 20-record limit,
cooldown, invalidation, races and one receipt per confirmation. The paid case
uses synthetic payment facts. Reissue creates no payment or checkout. Chromium
verified identical responses with and without a match and used a replacement
link during paused intake. No payment provider was contacted.

### 3.4 Decisions and waiting list

Use this matrix in `transitions.ts` for both server authorization and UI choices.
Re-read persisted state for each action. A promotion is explicit.

| Current state | Allowed actions and resulting state | Allowed staff resend |
| --- | --- | --- |
| `submitted` | Approve → approved, reject → rejected | None. Use public confirmation reissue. |
| `pending_review` | Approve → approved, reject → rejected, waitlist → waitlisted, cancel → cancelled | `registration_received` |
| `waitlisted` | Promote → approved, reject → rejected, cancel → cancelled | `waitlisted` |
| `approved` | Waitlist → waitlisted, cancel → cancelled | `approved` |
| `rejected` | Terminal | `rejected` |
| `cancelled` | Terminal | `cancelled` |

- [x] Check capacity in the same transaction as approval or promotion. Require the waiting-list setting for new placement. Preserve imported positions and test source ordering on subsequent recalculation by submission time with a deterministic tie break.
- [x] Store reviewer, review time, current message and private notes. Blank values must not reuse prior text. Keep before/after history private. Queue the appropriate event including `promoted` for promotion.
- [x] The source sets the confirmation timestamp on manual decisions from `submitted`. Preserve historical values, mark the decision source when known and distinguish a manual decision from an email click in new history.
- [x] **Verify** every allowed and denied pair, last-seat races, cancellations, disabled waiting lists, stale form submissions, waitlist renumbering and no internal notes in email. Port `registration_actions_test.ts`, `registration_double_opt_in_test.ts` and `registration_integrity_test.ts`.

The [review page](../src/app/%28frontend%29/manage/%28protected%29/courses/registrations/page.tsx)
is linked from each course for approvers and administrators. It checks the
course, current status and update timestamp on submission. The [commands](../src/lib/trustred/courses/decisions.ts)
reload grants and count seats under the write lock. Manual decisions record
`decisionSource: manual` in history and invalidate the link. An email click writes
a distinct confirmation event. Existing positions change only on a waiting-list
membership change. Equal submission times sort by CMS registration ID.

`course-decisions.int.spec.ts` checks the full action and resend matrix, private
notes, empty messages, competing approval and promotion, stale forms, viewer
denial, deterministic ordering and rollback on queue failure. The browser test
approves a confirmed registration and inspects the participant message.

**Phase 3 checks** on Node v26.15.1

- [x] Generate Payload types and the admin import map. Verify the migration on fresh and upgraded SQLite fixtures.
- [x] Pass TypeScript, lint and all 125 Vitest tests across 25 files.
- [x] Pass all nine Chromium tests without retries. The isolated browser fixture simulated open mode and used the private outbox as the mail sink.
- [x] Verify the production build includes all public intake routes and the protected review page.
- [x] Exercise worker recovery and SMTP delivery against an isolated test server in Phase 4.
- [x] Verify one acceptance through a loopback SMTP sink with competing workers, followed by restart, unavailable SMTP and a visible retry. No external delivery occurred.
- [ ] Verify authorized live SMTP delivery per installation. Keep production intake disabled until delivery is ready.

**Exit and pause.** Complete a free registration through a mail sink and every review
path. Disable new intake if necessary and retain the queue for the worker.

## Phase 4 — Deliver email and run jobs

### 4.1 Durable outbox

An in-memory deferred message disappears on restart. Persist messages with the
owning change. Reuse CMS SMTP settings and bounded transport timeouts.

- [x] Use unique event identities for automated mail and separate audited identities for intentional resends. Preserve deduplication after sent jobs leave the queue.
- [x] Claim due messages in small batches with expiring ownership, check ownership and eligibility near dispatch, send outside the write transaction and record outcomes conditionally. Recover expired claims.
- [x] Port backoff, six-attempt limit, permanent failure records and authorized retry. Treat skipped or unavailable SMTP as undelivered. Distinguish intentional demo suppression from delivery.
- [x] **Verify** rollback, process death before send, overlapping workers, stale acknowledgements and retry exhaustion. Document that a crash after SMTP acceptance but before acknowledgement can duplicate a delivery.

### 4.2 Templates and recipients

Port the source German text and HTML from `Courses/lib/email/templates.ts` using
CMS branding. Preserve each message's trigger and permitted fields.

- [x] Cover confirmation link, receipt, optional staff notification, approval, rejection, waiting list, promotion, cancellation, critical update, course cancellation and reminder.
- [x] On participant confirmation send a receipt plus the waiting-list status when applicable. Escape participant and administrator text. Exclude private notes and redact links in logs.
- [x] For course changes resume from a stored cursor, use the original snapshot, include only registrations submitted by the cutoff and still approved when visited. Deduplicate per event and recipient.
- [x] Recheck registration status, course state, start, reminder days and current confirmation binding immediately before relevant sends.
- [x] **Verify** recipient and body snapshots, an interrupted batch, approval changes, rescheduling, obsolete links and replay using the source email, reminder and notification tests.

### 4.3 Worker and operational visibility

Use one worker command in the CMS image. Evaluate the installed Payload jobs support
against atomic enqueue, leases and restart tests. If any guarantee is missing, use
the dedicated outbox and a small scheduler. Choose one scheduler per installation.

**Decision.** Payload jobs support scheduling and concurrency controls. The
installed runner's processing flag does not provide an expiring owner with
conditional acknowledgement or preserve the business event identity after
job deletion. Keep enqueue and the owning change in the same transaction.
Use `scripts/course-worker.ts` with the dedicated outbox. See
[deployment and recovery](DEPLOYMENT.md#courses-worker).

| Source schedule in UTC | Target behavior |
| --- | --- |
| Every 5 minutes | Drain up to 200 due emails, process up to 20 payment recoveries and resume bounded course notification batches independently. |
| 07:00 daily | Select reminders by organization calendar date. Record completed runs and test downtime across the scheduled time. |
| 03:00 daily | Apply approved 30-day retention only to terminal email failures. Preserve pending, leased and unresolved records. |
| Configurable demo schedule | Run only against an isolated demo installation under phase 9 controls. |

- [x] Package `scripts/course-worker.ts` with the same configuration, database volume and schema version as the web process. Start after migrations. Stop taking new work on shutdown.
- [x] Report heartbeat, last successful runs, queue depth, oldest due age, leased count, terminal failures, pending settlements and records requiring review.
- [x] Check each worker task in the health command and communication page. Flag missed reminders and enabled retention runs after ten minutes, even with a current heartbeat. Test startup, overdue work, invalid dates and disabled retention in `course-worker-health.spec.ts`.
- [ ] Agree on alert thresholds and escalation with each operator. The default heartbeat limit is ten minutes. Monitor failures, review cases and backlog separately.
- [x] **Verify** worker restart, two competing workers, missed schedules, clock changes, disabled mode, bounded backlog and safe cleanup with `background_maintenance_test.ts` and `email_outbox_integration_test.ts`.

- [x] Keep retention off by default. When approved and enabled, retire at most 100 unleased terminal failures per cycle. Keep event identities and delivery history.
- [ ] Obtain local retention approval before setting `TRUSTRED_COURSE_FAILURE_RETENTION=true`.
- [x] Phase 6 added bounded recovery of up to 20 due payments per cycle and a separate last-run marker.
- [x] Schedule the isolated demo reset at 03:00 UTC. Keep demo email suppressed.

**Phase 4 evidence** with local Node v26.15.1 and the existing Node v26.13.1 Alpine image

- [x] `course-registration` and `course-decisions` cover transactional enqueue, all eleven German messages, escaped content, approval changes, cutoff, cursor replay and local-day reminders. Phase 7 adds CMS links to the email templates.
- [x] `course-outbox` covers an abandoned lease, competing claims, ownership loss before dispatch, stale acknowledgement, stale links, rescheduling, exhausted retries and rollback. SMTP acceptance followed by a crash before acknowledgement can duplicate delivery after the two-minute lease expires.
- [x] `course-scheduler` and `course-operations` cover clock changes, missed runs, shutdown, task isolation, cleanup and restricted metrics. Chromium covers reviewer retry and viewer denial.
- [x] `tests/docker/course-worker.ts` ran after the packaged migrations with no external network. Two worker processes competed for one expired claim on synthetic data. The local SMTP server accepted one message and a subsequent restart sent none. The disabled run created no course settings.
- [x] All 140 Vitest tests and 9 Chromium tests passed. Type generation, import map generation, TypeScript, lint, production image build and Compose profile validation passed.

**Exit and pause.** Confirm stored work survives restart and can be drained. Pause
dispatch without clearing data if delivery behavior differs from the reference.
Stop the worker to halt dispatch. Pausing registration alone continues delivery.

## Phase 5 — Manage participants and reports

### 5.1 Dashboard and lists

The old dashboard combines search, status counts and paged registrations. Provide
equivalent access under `/manage/courses` with links limited by role.

- [x] Add German navigation for overview, courses, registrations, waiting list, payments, communication and settings. Route course-only staff to their permitted landing page.
- [x] Implement `/manage/courses/registrations` and `/manage/courses/waitlist`. Preserve `q`, `status`, `courseId`, `dateFrom`, `dateTo`, local dates, stable paging, back links and course-scoped views.
- [x] Show upcoming courses, pending and unconfirmed counts, approved seats, waiting list, remaining capacity, authorized revenue, failed mail and payments requiring review.
- [x] **Verify** totals and paging against `admin_data_reads_test.tsx` and `course_summaries_test.ts`. Check large lists without loading full participant records for every count.

The overview uses all registrations for its totals and shows the next five active
courses. The course list calculates seats and revenue for the visible page.
Payment navigation opens the Phase 6 reconciliation workspace for reviewers. Settings leads to course access
management. Only CMS settings administrators can change global course settings.
Lists show 50 rows per page and use the site timezone for inclusive submission
dates. Waiting lists sort by course, position, submission time and ID.

### 5.2 Detail, communication and history

Operational logs do not provide the source's participant timeline. Keep durable
business history and protect it as participant data.

- [x] At `/manage/courses/registrations/[id]` show participant, course, consent, confirmation evidence, payment, reviewer, notes, allowed actions and combined audit/email history.
- [x] At `/manage/courses/communication` show authorized delivery outcomes and recovery actions. Enforce the phase 3 resend matrix on the server and audit every request.
- [x] **Verify** more than 500 timeline entries, equal timestamps, deleted actors, denied access, double clicks and stale resend requests. Check private fields never appear in participant messages or public responses.

Viewers can read registrations and limited history. Reviewer-only fields include
private notes, message text and capture IDs. Confirmation evidence comes from
activity across the entire history. A timestamp with no evidence has unknown
origin. Accepted resends persist one activity and one outbox event together.
Rejected resend commands log the actor and status without form contents.

### 5.3 Revenue and CSV

Use the source report as a functional baseline in `Courses/src/routes/api/admin/exports/registrations/route.ts`.
Row filters must not narrow whole-course revenue.

- [x] Stream a permission-checked export with the 19 baseline columns, order, escaping, date semantics, reviewer references and legacy identifiers. Preserve formula protection after leading whitespace.
- [x] Sum actual paid cents by stored currency, including courses later made free. Keep the aggregate blank for mixed or unknown currencies and retain the per-currency JSON column.
- [x] **Verify** fixture comparisons for zero, single, mixed and unknown currencies, filtered rows, commas, quotes, newlines and formula-like fields. Deny viewers.
- [x] Repeat revenue and CSV comparisons using the Phase 6 workflow with synthetic provider responses. External reconciliation remains open in 6.4.

[Export contract](API.md#course-registration-export) · [Management pages](ARCHITECTURE.md#course-management-and-reports)

**Phase 5 evidence** on Node v26.15.1 with synthetic SQLite data

- [x] `course-queries` and `course-participant-lists` check 1,000 courses, 504 registrations, grouped counts, stable paging, local date boundaries, search, course filters and waitlist ordering.
- [x] `course-decisions` checks 502 simultaneous activity and delivery entries, missing actor references, manual decisions, restricted projections and concurrent and stale resends.
- [x] `course-export` compares the 19-column report, legacy and current reviewer references, currency groupings and 101 equal-time rows across two streamed batches.
- [x] Chromium checks course-only navigation, viewer denial, registration review, an actual CSV download, email confirmation evidence, the timeline, return navigation and retry. All nine browser tests passed without retries.
- [x] All 150 Vitest tests passed across 30 files. TypeScript, lint, admin import map generation and the production build passed. The build includes the list, detail, waiting list and CSV routes.

**Exit and pause.** Staff can complete daily tasks and reproduce reference reports.
Hide unfinished payment controls until phase 6 passes.

## Phase 6 — Migrate PayPal

### 6.1 Configuration and reservation

The source reserves a registration before calling PayPal. Preserve that order and
the separation between payment credentials and publicly visible course prices.

- [x] Add enabled, sandbox/live, currency and recipient controls at `/manage/settings/courses`. Use existing protected configuration patterns. Require separate authorization for credential handling and external payment tests.
- [x] In addition to shared registration limits, enforce separate PayPal creation and callback limits of 20 and 60 per address per 10 minutes. Re-read the active course, registration window, capacity, price and duplicate claim inside the reservation transaction.
- [x] Persist the pending ID, reserved registration ID, participant input, fingerprint, expected amount, currency, expiry and recovery metadata before creating an order outside the transaction. Bind the order to the pending ID.
- [x] **Verify** simultaneous submissions create at most one checkout. Test changed prices, disabled payments, a free course without PayPal, interrupted order creation and a stale reservation.

`course-checkout` and `course-intake` verify duplicate and free-versus-paid
races, network interruption, stale writes, redirect validation, price changes
and shared registration limits with separate provider budgets. An interrupted create retains its claim for
review. The only checkout redirect follows a committed, matching order.
See [operator setup](DEPLOYMENT.md#paypal-checkout-and-recovery).

### 6.2 Payment states and callbacks

Retain the source state vocabulary from `Courses/lib/payments/paypal.ts` and recovery
rules from `Courses/lib/payments/service.ts`. Browser redirects alone cannot prove payment.

| Stored state | Permitted next work |
| --- | --- |
| `creating` | Finish order creation or investigate an interrupted request. Do not start a second order blindly. |
| `checkout_created` | Accept a matching, unexpired browser return. Release only a provably untouched checkout on cancellation or expiry. |
| `capture_started` | Persist ownership before capture. On uncertain outcome inspect the existing provider order first. |
| `settlement_pending` | Repeat provider lookup after the recovery delay even after checkout expiry. |
| `captured` | Complete the reserved registration once, then finalize. Do not capture again. |
| `finalized` | Return the existing outcome on replay. Preserve historical payment facts. |
| `requires_review` | Stop automatic capture. Retain the evidence and assign an authorized reviewer. |

- [x] Validate state, order ID, provider custom ID, capture ID, amount, currency and completed status. Preserve the source one-hour new checkout window and imported absolute expiries.
- [x] Keep the original request identity for eligible retries, including `capture-<pendingId>`. Never invent a new request identity for a legacy uncertain capture. Route ambiguous records to review.
- [x] Guard state changes with expected version and owner. Prevent a late failure from replacing newer success. Never expire uncertain settlement states or release their duplicate claims prematurely.
- [x] **Verify** wrong order, price mismatch, cancellation during capture, duplicate returns, unknown outcomes, legacy checkouts without a state version and recovery without browser cookies.

`course-paypal-http` exercises the CMS handlers and provider adapter with
mocked HTTP responses. The return still works after pausing, disabling new
payments and changing the configured environment. `course-payments` covers
concurrent owners, provider mismatches, replay and expired legacy orders.
Untouched cancellations and expiries release the fingerprint and retain a
resolved record under `requires_review` for the order history. They appear in
the released list and do not count as open reviews.

### 6.3 Settlement and registration

Availability may change after money is captured. Preserve the payment and finalize
the reserved submission without running new-intake eligibility again.

- [x] Atomically link exactly one matching registration, payment, confirmation, audit and queued message. Validate the existing participant and capture if resuming a partial legacy finalization.
- [x] Preserve paid timestamps and actual amounts. Record conflicting captures for review without losing either provider reference. Do not automatically approve a paid participant.
- [x] **Verify** interruption after remote success, after local capture persistence and after registration creation. Repeat the callback and worker concurrently. Expect one registration, one confirmation intent and no additional charge.

`course-payments` injects lost responses and a failed confirmation insert.
It checks matching and conflicting partial registrations, a changed fee,
archive, an expired checkout, and a 21-item backlog with a 20-item limit.
The worker uses the provider timestamp when available and otherwise records
the first local observation of completion. It never approves a participant.

### 6.4 Review and financial reconciliation

Make uncertain money visible at `/manage/courses/payments`. Do not infer settlement
from an administrator changing a registration status.

- [x] Provide restricted search, reason, last lookup, safe provider recheck, reviewer and audited resolution. Include declined, denied, failed, refunded and reversed observations. Keep cancellation and refund actions separate.
- [x] Port `payment_integrity_test.ts` with a fake provider.
- [x] Run the paid HTTP journey with simulated PayPal responses. While paused, replay the callback, reissue the link, reject the obsolete and used links, and confirm once without a staff session. Verify the original EUR 19.05 capture stays attached with no additional provider calls.
- [ ] Obtain separate authorization to handle credentials and run PayPal sandbox journeys, including return and cancellation on the CMS host.
- [x] **Verify** every observed capture maps to a registration or explicit review entry. Compare fake provider totals, paid registration totals and Phase 5 CSV by currency.
- [ ] Compare an authorized provider report to the installation's captures, registrations and CSV by environment and currency. Account for all differences before release.

`course-payment-review` exercises role checks, assignment, terminal provider
observations, stale decisions, reopening, conflicting captures, late evidence
and currency totals. Chromium checks restricted navigation and the settings
round trip. See [the HTTP contract](API.md#paypal-checkout) and
[recovery rules](ARCHITECTURE.md#course-payments).

**Phase 6 evidence** on Node v26.15.1 with isolated SQLite databases

- [x] Generate Payload types and the import map. Check the migration on a fresh and upgraded database. Run TypeScript, lint and the production build.
- [x] Pass 184 Vitest tests across 34 files and all nine Chromium tests without retries. The HTTP tests replace PayPal with a local fake. No external checkout ran.
- [x] Start the worker on the migrated database and verify the payment checkpoint. Run the bundled worker twice with an expired untouched checkout. Verify one release and one audit event.

**Exit and pause.** Disable new paid checkouts independently if necessary. Keep recovery,
callbacks and manual review available for existing payments.

## Phase 7 — Integrate the website

### 7.1 Catalogue and registration pages

CMS has a catch-all page renderer. Inventory existing slugs and navigation before
adding fixed routes. Keep source IDs only for data reconciliation.

- [x] Build `/kurse`, `/kurse/[slug]` and `/kurse/[slug]/anmeldung` under `src/app/(frontend)/`. Reserve static child names and resolve collisions without overwriting existing pages.
- [x] List active future courses ordered by start. Allow active detail pages while enforcing the actual intake window. Show title, image when present, location, dates, deadline, fee, seats, waiting list and a clear next action.
- [x] Implement `/kurse/bestaetigen`, `/kurse/bestaetigung-erneut-senden`, `/kurse/zahlung/erfolg` and `/kurse/zahlung/abbruch`. Distinguish pending payment, review, expired links and confirmed registration. Keep private responses out of shared caches.
- [x] **Verify** phone and desktop layouts, keyboard operation, labels, focus after errors, German status wording, disabled states, privacy consent and active versus archived visibility. Compare `frontend_status_labels_test.ts` and the reference end-to-end journey.

The CMS defaults have no `/kurse` page. Published CMS content keeps priority
at the catalogue, detail and signup paths. Activation checks for an existing
`kurse` slug and refuses the change until it is renamed. The page editor also
reserves that slug while enabled. The course editor and Payload validation
reserve the fixed child names in the [cutover guide](DEPLOYMENT.md#courses-website-cutover).

`course-public` and `course-website` check eligibility, ordering, seat counts,
visibility, collisions and payment messages. The Chromium registration test
covers 375 × 812 and 1280 × 800, keyboard entry, consent, error focus, link
rotation, approval and the private queue. Compared with
`frontend_status_labels_test.ts` and `e2e_registration_flow_test.ts`, the CMS
keeps confirmation, review and approval separate. It uses “Prüfung ausstehend”
for a confirmed application under review and “Zugesagt” for approval.
`course-decisions` also covers rejection and invalid transitions.

### 7.2 Page builder, events and site content

Reuse the site shell, navigation, footer, contact details, metadata, consent controls
and media. Keep the existing event workflow intact when no course is linked.

- [x] Add `src/blocks/CoursesBlock.ts` with heading, intro, maximum count, upcoming or manual selection, availability and catalogue link. Update registration, defaults, validation, builder summaries, renderer and generated types.
- [x] Add an optional course relationship to `Events.ts` and the management editor. Update event detail, agenda and feed actions together. Preserve `registrationEnabled` and `/mitmachen` for unlinked events. Define a safe fallback for disabled or unpublished targets.
- [x] Prevent private course details from being populated through public events or block relationships. Keep internal events private. Avoid duplicate calendar entries and preserve ICS output.
- [x] Compare standalone home, imprint and privacy templates with the CMS defaults. Link published legal pages in the footer and link the privacy page beside registration consent.
- [x] Publish synthetic imprint and privacy pages in disposable Chromium storage. Verify the footer, consent link, required labels, keyboard order, error focus and removal of the confirmation fragment after success.
- [ ] For each installation, review actual page content with the organization. Approve the merged registration, payment and email disclosures, publish both pages and verify the live links.
- [x] **Verify** anonymous and staff previews, unpublished selections, disabled module, stale links, event editing, existing page blocks, media usage and navigation.

The standalone `public_home_content.ts` introduces the catalogue and links
to course selection and contact. Retain the CMS home and contact details.
Insert **Kursliste** where appropriate and point the main action to `/kurse`.
The old imprint pulls organization, representative, address, email and phone
from the environment. Compare these with CMS legal and contact settings before
publishing `/impressum`. The old privacy template describes signup, status mail,
Google Fonts, retention and rights. Review actual services, consent, PayPal,
SMTP, retention periods and contact details before publishing `/datenschutz`.
No site copy is overwritten automatically.

`course-block`, `course-block-builder`, `course-events` and `course-transactions`
exercise previews, editing, privacy, deletion, calendar output and media.
The [website migration](../src/migrations/20261219_140000_course_website.ts)
adds page and version tables and an indexed event foreign key. Payload tries
to build a GraphQL type for a relationship to a private collection even when
hidden. The editor therefore saves a validated numeric `courseId`. Public
responses omit it. The server resolves active targets in batches. Unavailable
links fall back to contact on event details. No course creates a calendar event.

### 7.3 Replace standalone routes

The standalone service ends at cutover. Publish the CMS route list and breaking changes.

- [x] Move navigation, forms, generated mail and checkout destinations to CMS URLs. Use CMS login, new checkout state and new confirmation tokens. Document the [route list](API.md#public-course-pages) and [operator steps](DEPLOYMENT.md#courses-website-cutover).
- [x] Check CMS runtime code for standalone dependencies and verify retired confirmation, return and cancellation paths are unavailable in Chromium.
- [ ] Notify self-hosted operators and confirm they have updated monitoring, provider configuration, saved links and integrations.
- [x] Exclude legacy endpoints, session forwarding and standalone callbacks from CMS.
- [ ] Reconcile outstanding orders on each installation, rehearse the cutover and retire the standalone host, jobs and proxy rules.
- [x] **Verify** the new routes work without the old host, imported records cannot reactivate old credentials and old callback IDs cannot initiate payment.

Chromium checks that standalone confirmation and PayPal return paths give
404. `course-registration` rejects a matching imported digest and verifies a
fresh reissue. `course-payments` rejects imported return and cancel references
without calling the provider and routes due imported orders to manual review.
`course-paypal-http` uses a fake provider. Phase 8 also checks that the
importer excludes sessions, old tokens and confirmation bodies. These checks use
synthetic records.

**Phase 7 checks** on Node v26.15.1 in an isolated CMS copy

- [x] Regenerate Payload types and the admin import map. Verify fresh and repeated SQLite migrations.
- [x] Pass TypeScript, ESLint, oxlint, the production build and 199 Vitest tests across 39 files.
- [x] Pass all nine Chromium tests without retries using a disposable database and local mail queue.

**Exit and pause.** Keep new routes hidden until the rehearsal passes. Confirm no
unresolved checkout depends on the standalone service.

## Phase 8 — Import and reconcile

### 8.1 Data mapping

Classify every exported family. Derived storage can be rebuilt. A delivery identity
or an unresolved checkout may be the only evidence preventing a duplicate operation.

| Source KV family or record | Action in CMS |
| --- | --- |
| `users`, bootstrap markers | Review normalized matches, active status, protected identities and role assignments. Map legacy actors even if no login remains. |
| `courses` | Preserve ID mapping, timestamps, status, fee, window and reminder semantics. Escape plain text before conversion. Resolve slug collisions deterministically. |
| `registrations` | Preserve all participant fields, consent, confirmation and review times, staff references, notes, status, position and payment history. |
| `pending_paid_registrations` and fingerprint reservations | Restore all seven states, pending input, reserved IDs, provider correlation, expiry, version, capture and retry facts. Reconcile with paid registration history without creating duplicate payments. |
| `registration_optin_tokens`, `registration_optin_current` | Count and exclude. Preserve confirmation history on registrations. Issue new CMS links only for eligible submissions after activation. |
| `audit_logs`, `email_logs` | Retain IDs, actor provenance, timestamps, payload privacy and ordering, including deleted entities. |
| `email_outbox`, `email_dead_letters`, `email_outbox_events` | Restore pending and terminal states, attempts, next delivery, reminder bindings and sent identities. Confirmation messages are history only. Their old bodies and pending payment confirmation tokens are omitted. Resolve in-flight sends before reclaiming leases. |
| `course_reminders_sent` | The source writes this marker when queuing a reminder. Prefer dated outbox identities and preserve queued or failed work. Use the undated marker only when no dated evidence exists for that course, lead time and registration. |
| `course_notification_events` | Restore committed change, cutoff, actor and progress. Translate cursor ordering using original IDs or replay with verified deduplication. |
| Status, course, submission, mailbox, audit and email indexes, revisions and public snapshots | Rebuild indexes, projections and availability. Verify counts against authoritative records. |
| Sessions, staff login links, temporary limits, locks | Exclude old authentication and locks. Reauthenticate staff, activate new limits and expire old ownership only after workers stop. |

- [x] Test reminder markers alongside queued and failed mail and after rescheduling. Recover missing reminder metadata from the dated event key without suppressing a later start.
- [x] Register each source family in the importer with its mapping, validation, dependency order and exclusion reason where applicable.
- [x] Add fixtures for historical missing fields, expired links, partially processed notifications and payment records without registrations.
- [x] **Verify** every manifest family has one explicit disposition. Fail on unmapped records and compare per-family totals before writing.

The reminder regression tests in `course-mapping.spec.ts` use the marker written
by `Courses/lib/email/service.ts` immediately after enqueue. Before the fix a
queued or failed delivery could block import and an earlier reminder could hide
a rescheduled one. The dated identity now determines which schedule is covered.

The version 1 registry in `scripts/courses/mapping.ts` covers 13 authoritative,
11 derived, two transient and six excluded families. Only authoritative families
supply files. The reader checks file membership, sizes, digests and line counts.
The mapping tests cover missing values, payment ownership, interrupted notification
progress and waiting-list order. Old authentication and confirmation links expire
at cutover. New course actions use the mapped CMS slug.

### 8.2 Importer and conflict handling

Follow the [offline procedure](DEPLOYMENT.md#offline-course-transfer).
Startup creates only the import journal schema. The separate import and verification
commands require an existing disabled target, exact site name, reviewed staff map,
source label and independently recorded manifest checksum. Stop web and workers first.

- [x] Validate manifest, types, dates, currency, source identity, references and expected target site. Dry run with no writes, emails, provider calls or staff invitations.
- [x] Use a restricted import context. Validate separately provisioned users and apply actor mappings, courses, registrations, payments, confirmation eligibility, histories, delivery identities, queued messages and notification progress in dependency order. Resolve circular references in a second pass.
- [x] Journal completed batches with source IDs and content checks. Skip identical rows, report changed rows and never overwrite unrelated CMS edits. Stop on unresolved identity, capture or ownership conflicts.
- [x] Rebuild indexes and public reads. Keep background processing off. Protect sensitive pending payloads and never emit raw records in reports.
- [x] **Verify** a dry run, interrupted import, resume, second identical import, invalid manifest and conflicting target data. Expect zero duplicate rows, permission escalation, SMTP sends and PayPal calls.

`tests/int/course-import.int.spec.ts` exercises both commands on disposable SQLite.
The dry run validates the proposed rows in memory. Apply allocates IDs before
resolving references and commits one batch with its journal under `BEGIN IMMEDIATE`.
A forced insertion failure leaves no partial import. Resume reruns the whole batch.
The same input then inserts zero additional rows. Changed inputs or edits block replay.
Size memory for the snapshot and the target course tables before downtime.
The importer cannot provision staff or assign roles.

### 8.3 Rehearsal and reconciliation

Rehearse on an isolated copy of the destination. For a final import use a clean
pre-import target or a verified change process that accounts for deletions and expired
records since rehearsal. Do not blindly append a second snapshot.

- [x] Verify synthetic destination rows against the mapped snapshot, including ordered membership, amounts, consent, staff references, histories and delivery state. Detect target changes against the recorded CMS baseline.
- [x] Restore a disposable pre-import backup. On a separate activated copy test fresh reissue, obsolete confirmation rejection and blocked legacy callbacks.
- [x] Measure the small synthetic run. Apply took 16 ms, verification 11 ms and restore 32 ms. These timings cannot predict an installation's downtime.
- [x] Run the standalone exporter and verifier on a closed synthetic KV file and a restored backup with Deno 2.9.9. Both verified 15 authoritative records across a manifest of 32 families. The CMS accepted the frozen output directly. Dry run and repeat inserted zero rows. Apply and verification agreed on 15 target rows.
- [x] Compare fixture expectations directly to SQLite in `course-import.int.spec.ts`, independently of the importer. Confirm one approved, one submitted and two ordered waiting-list records, consent and reviewer history, a USD 16.00 capture and a pending EUR 15.00 order. Check reservations, audit and mail history, sent, suppressed, queued and failed work, attempts, oldest due time and notification progress.
- [x] Verify existing users, grants, settings, content, form data and media references through transfer and restore. Verify the restored media bytes separately in `course-recovery.int.spec.ts`.
- [ ] Repeat all timings on the installation's offline copy and validate the snapshot provenance.

The end-to-end rehearsal used the standalone scripts with network access disabled
for Deno and synthetic input based on `tests/fixtures/course-export.ts`. Unlike
the in-process timings above, these wall times include CLI startup.

| Local step | Elapsed |
| --- | ---: |
| Frozen source export and standalone verification | 102 ms and 63 ms |
| Restored source export and standalone verification | 57 ms and 46 ms |
| CMS dry run, apply and verification | 718 ms, 411 ms and 411 ms |
| Repeat apply | 471 ms |

The direct SQL comparison uses a separate, larger fixture. Its in-process apply,
verification and restore took 16 ms, 10 ms and 46 ms. Its pending order and
failed mail are intentional test cases. They do not establish provider acceptance.

The verifier uses the same mapping as import. It detects storage differences but
cannot independently prove the mapping, financial totals or media contents.
For each installation, the operator and finance reviewer must still do the following.

- [ ] Compare per-course and per-status counts, approved seats, ordered waiting-list IDs, normalized fields, timestamps, consent, reviewer mapping and confirmation eligibility.
- [ ] Compare provider order and capture IDs, historical paid cents by currency, unsettled amounts, reservations and review ownership. Account for payments with no finalized participant.
- [ ] Reconcile the installation’s audit and email histories, sent identities, outstanding and failed jobs, attempts, oldest due times and notification progress.
- [ ] Compare pre-existing CMS users, grants, content, form submissions, settings and media references. Validate restore and measure export, import, verification and rollback duration.
- [ ] **Verify** zero unexplained differences, zero orphaned required relationships, zero duplicate captures and zero unassigned exceptions. Record only counts, approved exceptions and protected evidence references.

**Exit and pause.** Obtain acceptance of the rehearsal, downtime and recovery plan.
Discard only owned disposable test resources. Preserve approved backups and the source.
Do not enable workers on a rehearsal copy connected to live services.

## Phase 9 — Release and retire

### 9.1 Deployment, operations and demo isolation

The current Docker image runs migrations before Next.js. Package the worker and
administrative tools without making them mandatory for installations without Courses.

- [x] Update `Dockerfile`, `docker-compose.yml`, startup checks, package scripts, example configuration and CI. Mount the same local SQLite storage for web and worker. Ensure only the migration runner upgrades the database.
- [x] Test standalone startup, disabled mode, fresh setup, tracked upgrades, legacy baseline handling, manual migrations, backup and restore, disk-full errors and graceful worker shutdown.
- [x] Use a separate demo database and synthetic identities. Preserve banner, seed-once, additional demo data, scheduled reset, simulated payments, blocked deletion and suppressed outgoing email. Restrict demonstration login shortcuts to isolated demos.
- [x] Replace broad KV reset with a guarded demo-only process. Prove a wrong database or production mode refuses reset. Never reset shared users, media or website content.
- [x] Update [architecture](ARCHITECTURE.md), [API](API.md), [development](DEVELOPMENT.md), [deployment](DEPLOYMENT.md), [design guide](DESIGN_GUIDE.md), README and changelog with enabling, account changes, proxy requirements, worker operation, restore, unresolved payments and breaking route changes.
- [x] **Verify** a clean Docker environment can run the enabled and disabled application without Deno. Simulate restart, unavailable SMTP and worker lag. Confirm local probes identify the affected service.
- [x] Check local failure signals for a stale heartbeat, invalid reminder checkpoint and failed delivery. Confirm the probe recovers after a new successful worker cycle.
- [ ] Trigger the installation's external alert route and confirm the on-call operator receives the correct failure.

The Node 26.15.1 Alpine image intermittently crashed during migration shutdown,
including after explicit SQLite cleanup. The underlying cause is unconfirmed.
The Debian Bookworm slim image passed five fresh migrations and schema checks.
`tests/docker/course-worker.ts` also passed with networking disabled. It exercises
packaged transfer, disabled and enabled modes, restart, stalled processing,
competing workers and delivery to a local SMTP test server. The SQLite recovery
test restores a backup after a simulated disk-full write failure.

- [x] Verify the packaged probe reports an invalid reminder checkpoint with a fresh heartbeat. Clear the synthetic fault, run another cycle and verify recovery without sending another message.

The [local demo](DEVELOPMENT.md#isolated-courses-demo) requires its own marked
database. Login can prefill the demo address but still requires authentication.
Normal production installations reject demo mode. The separate
[practice container](DEPLOYMENT.md#hourly-practice-site) requires temporary
storage and a disposable account. Docker replaces its entire site hourly.

### 9.2 Release evidence

Use the source test suites as a behavior reference and retain CMS regression coverage.
Run only against isolated test storage with mail and payments intercepted unless a
separate integration test is authorized.

| Source tests under `Courses/tests/` | CMS evidence |
| --- | --- |
| `rbac`, `auth_magic_link_*`, `security_helpers`, `security_mail_regression`, `hardening_regression` | Access matrix, account transition, proxy, origin, redaction and mail tests |
| `course_pricing`, `timezone`, `public_snapshot_service`, `frontend_status_labels` | Validation, time boundaries, public data and UI fixtures |
| `registration_actions`, `registration_double_opt_in`, `registration_integrity` | All transitions and concurrency tests against actual SQLite |
| `email_templates`, `email_outbox_integration`, `course_reminders`, `course_notification_events`, `background_maintenance` | Mail sink, failure injection, fake clock and worker restart tests |
| `admin_data_reads`, `audit_repository`, `course_summaries` | Report, permission, timeline and pagination comparisons |
| `payment_integrity` | Provider simulation, interrupted operations and separate sandbox evidence |
| `demo_mode`, `e2e_registration_flow`, browser and runtime checks | Playwright staff and participant journeys, Docker smoke tests and demo isolation |

- [x] Run a synthetic concurrency test with eight free registrations, eight simulated checkouts, two simultaneous last-seat approvals and one worker cycle. One approval succeeded and the other returned the expected conflict. Median latency was 137 ms and the 95th percentile was 275 ms. Maximum queue lag was 220 ms and restart took 6 ms. No unexpected failures or lock retries were observed.
- [x] Regenerate and compare Payload types and the import map. Run the common checks on isolated storage with synthetic identities, payments and mail.
- [x] Check synthetic test output for fixture mailboxes, confirmation fragments, token and state query values and a private review note. No matching values appeared in the Vitest, Chromium, load or Docker logs checked.
- [ ] Complete the installation review of access rules, public data, personal information in logs, new links, accessibility and error handling.
- [x] Run the larger local burst with 100 free registrations, 100 simulated checkouts, two last-seat decisions and one worker cycle. One decision won. The expected conflict was the only rejection. Median latency was 1,266 ms, p95 was 1,735 ms, maximum measured mail age was 1,830 ms and the follow-up worker cycle took 4 ms. No transaction-start retries were observed. This single-process sample does not establish a site peak.
- [ ] Load-test concurrent registration, the last seat, checkout and worker activity at expected peak volume. Record latency, SQLite contention, retry failures, queue lag and recovery time. Agree on acceptable limits per deployment before rollout.
- [x] List outstanding external checks, responsible roles, impact and release decisions below. Site leads must assign named owners before release.
- [ ] **Verify** all required checks have evidence. Assign named owners and record decisions for each open site check. Block launch on broken privacy controls, missing records, unresolved payment discrepancies or an untested recovery path.

| Outstanding evidence | Owner | Impact and decision |
| --- | --- | --- |
| Frozen export, custody, independent reconciliation, media and both restores | Site operator | Unknown loss or downtime. Keep writes paused during transfer and block switch until verified. |
| Provider sandbox, outstanding orders, captures and refunds by currency | Finance reviewer | Unknown settlement. Keep paid intake closed until reconciled. |
| Real SMTP, proxy, peak load, alert delivery and response limits | Operations lead | Delivery, capacity and network protections remain unproven. Block opening until accepted. |
| Staff access, public content, mobile accessibility, legal terms and support cutoff | Organization lead | Hold release and retirement until reviewed and authorized. |

### 9.3 Cutover runbook

Use a single writer for each installation. Rehearse how incoming callbacks are
handled while both applications are paused. Do not lose provider events or acknowledge
an operation that was never stored.

- [x] Exercise paused callbacks and reject imported legacy payment actions on synthetic fixtures. A live switch still requires a provider event handoff and reconciliation.
- [x] Rehearse the component steps on isolated fixtures. Freeze the synthetic KV writer, transfer into disabled CMS storage, check staff and public routes, exercise registration and payment callbacks and verify worker recovery. No traffic switch was performed.
- [ ] **Before the window** obtain release authorization, assign a cutover lead and rollback decision maker, agree on abort conditions, confirm the standalone support cutoff and test offline restoration of both systems.
- [ ] **Prepare** deploy CMS with intake and dispatch off. Back up the target database and media consistently. Prevent unrelated writes during any operation that may require restoring that backup.
- [ ] **Freeze** stop new source submissions, staff changes and checkout creation. Account for in-flight callbacks and delivery requests, reconcile known outcomes, stop legacy jobs and ensure no writers remain. Drain or expire open checkouts before final shutdown. Block cutover if any outcome still depends on a standalone callback.
- [ ] **Transfer** capture the final consistent source export, validate its manifest, import with all side effects suppressed and run every phase 8 reconciliation. Stop on any unexplained difference.
- [ ] **Switch** activate the CMS host and verify read-only pages, staff access, new links and provider routing. Record the moment CMS first accepts a write or performs an external action, including callbacks and worker activity.
- [ ] **Resume** enable recovery and delivery under one worker owner, check backlog and pending settlements, then reopen registration and staff writes. Keep the standalone service stopped.
- [ ] **Verify** check the first registration, confirmation, review, payment reconciliation, export and scheduled reminder cycle using approved evidence. Monitor errors, duplicate claims, queue age, new-route failures and capacity. Record acceptance for each installation.

### 9.4 Rollback and recovery

The decisive boundary is the first target write or external effect after import.
Changing traffic alone cannot reverse an email, payment or participant decision.

- [x] Exercise rollback before commit, backup restoration, interrupted payment recovery and worker failure after SMTP acceptance in isolated tests. SMTP can accept a message before the worker records success. A retry can deliver twice. Review provider evidence before replay.
- [x] Restore the frozen CMS database and media into an empty location. Replay retained changes from one synthetic SQLite writer. Check the new registration, sent identity, paused intake, unrelated post edit, media bytes, database integrity and foreign keys. Production recovery needs independent evidence from all writers and external services.
- [ ] **Before that boundary** stop CMS course processing, verify the source is unchanged and available, abort the cutover before retirement or keep intake paused for CMS repair. Retain the failed target for diagnosis under the agreed access controls.
- [ ] **After that boundary** pause intake and dispatch, preserve target data, identify all changes since switchover and reconcile provider outcomes and sent identities. Prefer a forward repair. After retirement recover forward in CMS and account for every new record, message and payment.
- [ ] **If the source is unavailable** recover CMS from the tested backup and retained changes in isolation. Reconcile all post-backup actions before reopening. Never restore an older whole-site database over newer unrelated CMS work.
- [ ] **Verify** repeat both recovery drills on the installation’s isolated copy. Include a callback during the switch and a worker failure after SMTP acceptance. Confirm no second capture, lost registration or concurrent writers.

### 9.5 Retirement

Retire dependencies only after the agreed observation period and acceptance of all
installations. The repository archive does not authorize retiring any installation.

- [x] The standalone repository is archived and the deprecation notice is online, as confirmed by the maintainer.

- [x] Verify the packaged CMS, importer, worker and isolated SQLite restore run without Deno or managed KV.
- [x] Exercise staff activation, login and revocation on disposable accounts. Verify account and course permissions, payment review and standalone-free recovery using the local tests.
- [ ] Confirm staff can log in, all approved exceptions have owners, remaining financial cases are recoverable in CMS and the CMS backup restores without the legacy service.
- [ ] Check legacy traffic, published links, integration consumers, scheduled jobs and provider URLs. Confirm no service still depends on the old host.
- [ ] Obtain explicit authorization before retiring hosting, revoking credentials or deleting data. Apply the agreed retention policy to protected exports and backups.
- [ ] **Verify** only CMS writes production data, no Deno process or managed KV call is required, and customer-facing installation and support instructions describe the new workflow.

**Exit and pause.** Declare migration complete only after the final checklist passes.
A paused installation remains a supported recovery case until accepted.

## Common checks for each implementation change

Use the project-declared Node version and matching nvm installation. Check
[development instructions](DEVELOPMENT.md) and the installed Next.js guides before
writing code. Keep the existing npm lockfile. Run focused tests with each item and
the complete suite before cutover. Repeat these checks on the final release candidate.

- [x] After schema edits run `npm run generate:types`. After component edits run `npm run generate:importmap`. Review the generated differences.
- [x] Run `npx tsc --noEmit`, `npm run lint` and relevant Vitest tests under `tests/unit/` and `tests/int/`.
- [x] Run `npm run test:int`, `npm run test:e2e` and `npm run build` for release candidates. Verify the bundled migration and worker commands in Docker.
- [x] Compare affected source and target behavior. Record evidence with the phase item, including failures and deliberate changes. Keep real participant data out of test artifacts.

The latest local review on Node 26.15.1 passed type checking, lint, 229 Vitest tests in 45 files, nine
Chromium tests with one worker and no retries, the production build and the
Docker rehearsal. The tests used synthetic data. No external delivery, provider
account, customer export or production site was used.

## Final acceptance checklist

### Local acceptance on synthetic data

- [x] Upgrade an existing schema with Courses disabled and restore the original site content, permissions and media.
- [x] Exercise grants, staff login, revocation, course management, decisions, communication and reports.
- [x] Submit, reissue and confirm free and simulated paid registrations without participant accounts.
- [x] Check capacity races, waiting-list order, consent, transitions and reviewer history against fixture expectations.
- [x] Check interrupted payment and email processing, including repeated callbacks, expired claims and the SMTP acknowledgement gap.
- [x] Compare notifications, reminder identities, CSV, paid history and currency totals against synthetic expectations.
- [x] Check the catalogue, legal links, public event actions, consent and keyboard navigation on disposable pages.
- [x] Rehearse export, import, independent comparisons, health checks and recovery. See 8.3 and 9.2 for scope and timings.
- [x] Check local demo isolation and run the packaged CMS without Deno. Restore the SQLite and media fixture independently.

### Installation acceptance

Complete the following checks separately for each installation after independent review.

- [ ] Existing CMS sites upgrade with Courses disabled, without content or permission changes.
- [ ] Authorized staff can manage courses, grants, registration decisions, communication and reports.
- [ ] Free participants can register, confirm and reissue links without a CMS account. Live payments stay blocked pending separate approval.
- [ ] Capacity, waiting-list order, all status transitions, consent and reviewer history reconcile.
- [ ] Payment recovery and interrupted email processing survive restart without duplicate capture or lost delivery intent.
- [ ] Notification recipients, reminders, CSV columns, historical revenue and currency grouping match the approved baseline.
- [ ] Public catalogue, new links, event integration, legal content and mobile access pass review.
- [ ] Each legacy transfer has a verified import. Record exceptions, operational monitoring and tested recovery for every site.
- [ ] Demo data is isolated. Production deployment, backups and restoration operate without Deno.
- [ ] The organization has accepted intentional changes and authorized the appropriate retirement steps.
