# TrustRed CMS Architecture

TrustRed CMS combines a public Next.js application, a purpose-built editorial
workspace, and Payload CMS in one deployment.

## System boundaries

Payload is the source of truth for:

- content
- media
- authentication and roles
- forms
- site configuration
- page structure

The application exposes three main surfaces:

| Surface   | Purpose                                         |
| --------- | ----------------------------------------------- |
| `/`       | Public website and collection detail pages      |
| `/manage` | Normal editorial workspace                      |
| `/admin`  | Advanced Payload administration and maintenance |

The custom `/manage` application owns the everyday editorial experience.
Payload `/admin` remains available for super-admin support, debugging, schema
inspection, and advanced maintenance.

## Project structure

```text
src/
├── app/
│   ├── (frontend)/          # Public site and TrustRed editorial UI
│   └── (payload)/           # Payload admin and API integration
├── collections/             # Payload collection configuration
├── globals/                 # Payload global configuration
├── components/trustred/     # Public and editorial UI components
├── lib/trustred/            # CMS, page builder, setup, seed and editorial helpers
└── payload.config.ts        # Payload configuration
```

## Content model

Dedicated Payload collections model:

- pages
- news
- events
- operations
- team members
- vehicles and equipment
- FAQs
- media
- warning presets
- forms

Site-wide contact data, branding, navigation, theme, imprint, SMTP, and setup
state are stored as Payload globals or related configuration.

## Editorial workspace

| Path               | Purpose                                    |
| ------------------ | ------------------------------------------ |
| `/manage/login`    | Editor login                               |
| `/manage`          | Dashboard                                  |
| `/manage/content`  | Pages and public content                   |
| `/manage/forms`    | Forms                                      |
| `/manage/media`    | Media management                           |
| `/manage/settings` | Site, SMTP, branding, and contact settings |
| `/manage/warnings` | DWD and NINA warning presets               |

Payload authentication and role-based access control protect editorial
operations. Local API calls made for a user must set `overrideAccess: false` so
Payload enforces that user's permissions.

## Course management

[Courses](COURSES_MIGRATION.md#phase-1--build-the-foundation) defaults to disabled.
When enabled, course-only staff sign in at `/manage/login` and land at
`/manage/courses`. Viewer, approver and administrator grants are separate from
editorial permissions. New staff activate via a CMS password reset link.
Existing accounts retain their other roles and credentials on grant or revocation.

Private course collections use server commands. Administrative commands recheck
grants and module state inside the write transaction. Keep related changes,
activity and queued messages in that transaction and send mail after commit.

Course staff can filter the catalogue by status and local start date. Course
administrators can create, edit, archive and delete eligible courses. Closing
keeps all registrations and payment facts. Setting `DEMO_MODE=true` blocks
course deletion independently of demo content seeding. Critical edits and
closure record notification snapshots for later delivery.

[Free registration](COURSES_MIGRATION.md#phase-3--register-and-review-participants)
stores the reservation, submission, confirmation digest, history and queued
message in one transaction. A reservation prevents duplicate submissions.
Only approved participants count against capacity. Confirmation links use a
URL fragment. The private mail queue stores the actionable link until it is
suppressed or delivered. The [worker](DEPLOYMENT.md#courses-worker) claims one
message per atomic SQLite update, verifies ownership and eligibility, then
calls SMTP outside the transaction. Delivery history and acknowledgement
commit together under the same lease. Unique event keys survive cleanup.

Approvers and administrators can open the course and select **Anmeldungen
prüfen**. The server and review form share the transition rules. Moving off
the waiting list requires an explicit decision. Private notes stay in the
registration and restricted history. Manual decisions on unconfirmed entries
are marked separately in the history.

### Public course pages and events

The [catalogue](API.md#public-course-pages), course block and event actions
use the same [public query](../src/lib/trustred/courses/public.ts). It reads
only active courses and counts approved places for the selected IDs. The
enabled catalogue shows future dates. Active past details remain readable.
An open intake window, capacity or waiting list and a usable payment method
for paid courses are checked again at submission.

Manual blocks store ordered IDs. Events store one validated course ID with
a SQLite foreign key. Raw IDs are restricted to the editor and server reads.
Public views never populate private course documents. Linking an event adds
an action to its existing views without creating a second calendar entry.
Unlink events before deleting the course.

### Offline transfer and recovery

The [importer](../scripts/courses/import.ts) runs outside the web and worker
processes. It verifies a pinned export manifest, validates account decisions
and builds a deterministic plan. A private in-memory SQLite database exercises
the installed constraints. Only apply opens the existing target for writing.
A single immediate transaction inserts the planned rows and the
`trustred_course_imports` journal. SQLite maintains indexes on insertion.
The catalogue queries current records directly.

Verification reconstructs expected rows from the same frozen files, compares
all stored columns and checks references and duplicate captures. The journal
binds a source to one manifest, staff mapping, plan digest and baseline of
existing CMS data. Verification is meaningful before opening the site to writes.
A changed snapshot requires a separate clean target. See the [transfer and
recovery rules](DEPLOYMENT.md#offline-course-transfer).

### Course management and reports

`/manage/courses` is the landing page for course-only staff. The overview
counts registrations in SQLite. The course list aggregates seats and revenue
for the current page. Viewers can search registrations, open the waiting list
and read a participant timeline. The timeline merges activity and delivery
outcomes before paging, with source and ID breaking timestamp ties.

Approvers and course administrators can review registrations, resend eligible
messages, inspect delivery outcomes and [download CSV](API.md#course-registration-export).
The same filter function serves lists and downloads. Payment review is
restricted to reviewers and administrators. Access management stays restricted
to administrators.

### Course payments

Free intake and checkout use the same unique participant reservation. Course
writers within one Payload instance queue before opening a SQLite transaction.
This prevents overlapping writes on one libSQL client from losing updates.
SQLite coordinates separate processes. The checkout verifies the committed
claim before provider I/O and the stored order before redirecting the browser.

The [checkout adapter](../src/lib/trustred/courses/paypal.ts) uses
[PayPal Orders v2](https://developer.paypal.com/docs/api/orders/v2/) and
[OAuth](https://developer.paypal.com/api/rest/authentication/). Only the
server reads environment-specific configuration. The payment stores its
environment, pending ID, expected price and stable request IDs. The server
checks provider order, custom reference, capture, status, currency and cents.
A browser return starts verification. It cannot mark a registration paid.

The callback and worker claim work by revision and owner before leaving the
transaction. Recovery looks up existing orders before any capture retry.
Completed evidence persists before the registration transaction. The latter
links the reserved participant, confirmation, history and outbox atomically.
A retry can complete that transaction after course closure or price changes.
Ambiguous identities or conflicting captures require review. Stale responses
cannot overwrite newer success. Conflicting late captures appear separately
on the review page, including for previously finalized orders.

## Page rendering

The public frontend renders Payload-managed pages and structured collection
routes. The visual page builder stores typed blocks for hero content, rich text,
media, forms, warnings, equipment, operation lists, feeds, calls to action, and
allowlist-sanitized custom HTML.

Shared block labels and descriptions live in the typed `pageBlockRegistry`.
Defaults, summaries, and validation are owned by focused page-builder modules so
the client builder remains orchestration and editing UI.

Specialized routes serve collection overviews and details for news, events,
operations, equipment, team members, and FAQs.

Public CMS routes use dynamic server rendering so published changes are read at
request time instead of being frozen into the production build.

## Data and media

SQLite is the default database. The default container database URL is:

```text
file:./data/trustred-cms.db
```

Default container persistence paths:

```text
/app/data
/app/media
```

Media uses local storage by default. Configuring the S3 environment variables
enables S3-compatible object storage and disables local media storage.

## Forms and email

Payload Form Builder provides reusable public forms. Form definitions are
restricted to content roles through Payload; public pages receive them only
through the server renderer. Submission creation is accepted only through the
validated server action; submission PII is restricted to settings roles. The
server validates required fields, types, options, length,
honeypot state, and per-client rate limits before writing or sending email. SMTP
configuration is managed through `/manage/settings`, including host, port,
credentials, sender identity, TLS options, and test delivery. SMTP is disabled by
default.

Public form submissions and their per-recipient delivery records share one
transaction. Delivery starts after commit. The worker retries eligible messages
even with Courses disabled. An uncertain SMTP acknowledgement requires review
before resending. Settings staff can inspect `/manage/deliveries`. See
[operations](OPERATIONS.md) for recovery and [API](API.md) for reporting.

## Database initialization and migrations

The container checks database state during startup.

`src/migrations/index.ts` is bundled into the image and pending migrations run
before the application server starts. Fresh databases run the baseline and all
later migrations. Databases created before migration tracking skip only the
baseline and run later idempotent migrations. This preserves existing data while
moving installations onto the tracked migration path.

Automatic startup migration checks can be disabled with:

```dotenv
TRUSTRED_RUN_MIGRATIONS=false
```

Database migrations must not seed customer-facing demo content by default. Any
migration intentionally writing demo data must use the demo-content guard.

The configured `SITE_TIMEZONE` is the single timezone used to interpret
editor-entered wall times and format public dates. ICS output remains UTC and
declares the configured site timezone.

Nested Payload operations inside hooks must receive the original `req` to remain
inside the same transaction. Hook-triggered writes must use context guards when
needed to prevent recursion.

## Deployment model

The production build uses Next.js standalone output. The Docker image bundles
the application server, migration runner, and seed utilities. SQLite data and
local media remain outside the container through persistent mounts.

See the [self-hosting guide](DEPLOYMENT.md) for runtime configuration, HTTPS,
storage, backups, and updates.

## Related documentation

- [Development](DEVELOPMENT.md)
- [Self-hosting](DEPLOYMENT.md)
- [Frontend design guide](DESIGN_GUIDE.md)
- [Project README](../README.md)
