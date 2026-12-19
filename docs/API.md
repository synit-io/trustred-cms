# TrustRed HTTP API

Payload exposes its standard REST API at `/api`, with authentication, collection
access rules, filters, sorting, and `page` / `limit` pagination. For example,
`GET /api/posts?page=2&limit=20` returns published posts to anonymous callers.
Forms require content access and submissions require settings access. the public website submits
forms through Next.js Server Actions. See the
[Payload REST documentation](https://payloadcms.com/docs/rest-api/overview).

## Courses

Only `organization-admin` and `super-admin` may read or update
`/api/globals/course-settings` with GET or POST. The default mode is `disabled`.
For staff setup on a test site, POST `{"mode":"paused"}`. Opening requires SMTP
configuration, a valid public origin, a published top-level privacy page and
recent worker checkpoints. See [the intake rules](OPERATIONS.md). Verify the [worker](DEPLOYMENT.md#courses-worker) before opening. Course records
have no generated REST or GraphQL operations. Course settings POSTs and course
staff actions require an exact `Origin` match with `TRUSTRED_PUBLIC_ORIGIN`.

### Operations and access

The offline importer and verifier have no HTTP endpoints. Run the
[administrative commands](DEPLOYMENT.md#offline-course-transfer) on an isolated
target. The web probes `/health` and `/ready` do not establish worker health.
Run `npm run courses:health` for database and worker checks. Error output names
the affected task without returning participant records.

Local demonstration mode simulates checkout and confirmation for synthetic
participants. It never redirects to PayPal or delivers messages. Its seeded
login address still requires a valid CMS password.

### Public course pages

Standalone routes and sessions are retired. Do not proxy old `/api/registrations/*`
requests, share login cookies or translate old identifiers into CMS actions.
Staff sign in through the CMS and use `/manage/courses`. The public routes use
CMS slugs and freshly generated links only.

| GET path | Display |
| --- | --- |
| `/kurse` | Upcoming active courses in start order, 12 per page. Use `?page=2` for the next page. |
| `/kurse/[slug]` | Active course details, availability and the current action. |
| `/kurse/[slug]/anmeldung` | Free or paid registration while eligible. |
| `/kurse/bestaetigen` | Explicit confirmation using the fragment of a CMS email link. |
| `/kurse/bestaetigung-erneut-senden` | Choose an active course or use a direct link with a CMS `courseId`. |
| `/kurse/zahlung/erfolg`, `/kurse/zahlung/abbruch` | Temporary status after returning from checkout. The URL alone proves nothing. |

Disabled mode hides course content and actions. Existing published CMS pages
keep their paths. Paused mode makes the catalogue visible without new intake.
Treat registration, confirmation, callback and result requests as private.
Bypass shared caches and strip query strings from logs.

The German registration form lives at `/kurse/[slug]/anmeldung`. It accepts
new free submissions only in open mode. While paused, pending participants can
still confirm and request another link. The following POST routes require the
same exact origin and accept URL-encoded bodies of at most 64 KiB.

| POST path | Form fields | Result |
| --- | --- | --- |
| `/kurse/aktion/create` | `courseId`, `firstName`, `lastName`, `street`, `houseNumber`, `postalCode`, `city`, `email`, optional `phone`, `consentAccepted=on`, `disclosureVersion` from the form | Queues a confirmation request. No seat is reserved. |
| `/kurse/aktion/resend` | `courseId`, `email` | Same response for matches, cooldown and unknown addresses. |
| `/kurse/aktion/confirm` | `token` from the confirmation link fragment | Consumes one current link and queues a receipt. |

Leave the optional `website` field empty on creation and resend. Unknown and
repeated fields are rejected. Responses are plain text with private, no-store
caching. Rate limits return HTTP 429 and `Retry-After`. The confirmation page
requires JavaScript and an explicit click. Never put tokens in query strings.

The GraphQL page form block is named `PageFormBlock` to avoid a collision
with the form builder's `Form` type. Its stored block slug remains `form`.

### PayPal checkout

Only sandbox writes are available in this build. The settings API rejects
enabling live payments. A stored live configuration cannot start checkout.
Callbacks and worker reconciliation can look up existing live orders on
the original account. They cannot capture them. Approved orders without
capture evidence go to review. Never use sandbox payments for real places.

`POST /kurse/aktion/paypal` accepts the same form as free creation plus
`amountCents` and `currency` from the displayed quote. The server compares
both to current course data before reserving. Successful checkout returns
HTTP 303 to the validated PayPal approval URL. Enhanced clients sending
`Accept: application/json` receive the validated `approval` URL in JSON.
On HTTP 409 with `X-Course-Refresh: 1`, reload the disclosure and price and
require fresh consent. Free and paid creation share
a limit of five requests per course and mailbox per hour and 20 per address
per ten minutes. PayPal creation also checks its own 20-request address limit
over ten minutes. Resend uses independent limits.

The provider returns to `GET /kurse/paypal/return` or
`GET /kurse/paypal/cancel`. Both require one opaque `state` and one matching
order `token`. They share a separate budget of 60 callbacks per address per
ten minutes. The fallback is one shared bucket when no trusted address is
available. No CMS cookie is required. Only a verified provider capture can
produce a paid registration. A valid callback returns HTTP 303 to a clean CMS
result URL. A signed HttpOnly cookie scoped to `/kurse/zahlung` carries only
the outcome and expiry for two minutes. Cancellation and expiry use `abbruch`.
The other page distinguishes settlement, pending checks and manual review.
Missing, expired or invalid cookies show no outcome. HTTP 400 indicates an
invalid reference, 404 disabled Courses, 429 throttling and 503 a temporary failure. Never retry by creating
another order after a payment with an unknown outcome.

### Course registration export

`GET /manage/courses/exports/registrations.csv` requires an authenticated course
approver or administrator and enabled Courses. The route returns HTTP 403 for
denied access, HTTP 400 for invalid filters and a private, uncached UTF-8 CSV on
success. Use `q` for name, mailbox or course title, `status`, `courseId` and
inclusive `dateFrom` and `dateTo` submission dates in the site timezone
(`YYYY-MM-DD`). Downloads include every matching page, newest submissions first.

CSV v2 preserves the order of the first 19 columns and appends
`payment_environment`, `revenue_environment` and `exported_at`. Update readers
that require exactly 19 columns before upgrading. Imported registration IDs take
precedence. Current reviewers use `cms:<id>`, with the legacy reviewer as a
fallback. Cells beginning with a spreadsheet formula marker after whitespace
receive a leading apostrophe. Protect downloaded files as participant data.

Revenue uses every paid registration for that course **in the revenue
environment of the row**, including participants outside the filters. An
unpaid row has a blank payment environment. Unlinked payments have an
`UNKNOWN` environment. Imports carry a `historical-` prefix. Only `live` counts
towards the default course revenue. Compare one summary per course and
environment rather than adding repeated totals. In management, select an
environment under Zahlungsabgleich to compare captures and bookings.

No payments gives zero cents. Mixed or unknown currencies leave both
single-currency fields blank. The JSON column reports each currency separately
and labels missing currency as `UNKNOWN`. Generation time is UTC. One SQLite
read snapshot covers the totals and all batches of 100 rows even if other
transactions commit during download. The snapshot closes on completion,
cancellation, failure or after two minutes. Discard interrupted downloads and
retry with narrower filters.

### Investigating interrupted PayPal checkout

A local reservation and the PayPal request ID are persisted before order
creation. The worker moves a stale create to review. Never replay a create
based on elapsed time. The request ID correlates the incident with provider
records. It does not prove that the order failed or guarantee deduplication
outside provider retention windows.

PayPal's [Orders v2 specification](https://github.com/paypal/paypal-rest-api-specifications/blob/main/openapi/checkout_orders_v2.json)
accepts a `PayPal-Request-Id` of 1–108 characters for create and capture.
The documented retention period is six hours. An account manager can arrange
up to 72 hours. Assume no extension. The CMS stores a UUID for creation and
a separate `capture-` key derived from the pending reference for capture.
Keep each key bound to its original operation and environment. PayPal's
[idempotency guidance](https://developer.paypal.com/api/rest/reference/idempotency/)
warns that simultaneous duplicates can fail and a repeat can report current
status. Neither a duplicate error nor an expired key proves non-payment.

A course administrator takes ownership in Zahlungsabgleich. Obtain the order
ID from an authorized provider report or provider support using the recorded
request ID. Enter it with a non-sensitive evidence reference and reason. A
fresh lookup must match the order, pending reference, amount, currency and
environment. The investigation cannot initiate a capture. A completed capture
uses the original registration. Only a matching voided order with no capture
can release an interrupted order reservation through this action. Do not retry
an uncertain charge. Keep records with missing or contradictory evidence,
including older imports without correlation details, on hold for provider and
finance escalation. Report late conflicting capture references separately.
Disposition documents the reviewed references without changing booked amounts.
New conflicting references return the payment to the open queue.

### Retiring duplicate checkout input

The operator decides retention periods before scheduling any cleanup. Record
approval, cutoff, exceptions, backup expiry and audit location for the site.

| Record | Purpose and handling |
| --- | --- |
| Registration and consent | Authoritative participant record. Follow the site's approved participant retention period. |
| Duplicate payment input | Recovery until terminal settlement. Preview eligible copies using the approved UTC cutoff below. |
| Payment evidence and review activity | Keep for reconciliation and the site's financial retention period. Never include personal details in review notes. |
| Pending and failed mail | Keep for retry or investigation. Use the separate failed-mail policy in the deployment guide. |
| Database and media backups | Restrict access until approved expiry. Reassess restored data before reopening service. |

With the intended `DATABASE_URL` configured on a migrated installation, run
`npm run courses:retire-input -- --before 2025-01-01T00:00:00.000Z` using an
approved past instant in place of the example. In the packaged image use
`node scripts/retire-course-input.js --before 2025-01-01T00:00:00.000Z`.
The default is a count-only preview. Check the target installation and
aggregate count. After explicit approval, add `--apply` to replace at most 100
eligible copies with a retirement marker. Record the aggregate result for
each batch. Preview again before continuing. This changes stored data and
cannot reconstruct retired input.

The cutoff applies to the payment's last update. Only released claims without
a capture and finalized payments with matching retained registrations qualify.
Active claims, imports and open investigations are excluded. Financial facts,
activity and registration rows remain intact. A restored backup may contain
retired copies. Repeat the preview against the restored database and follow
the approved retention policy before returning it to service.

## Custom routes

| Method and path            | Request                                             | Response                                                                                                                                                                                                             |
| -------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /manage/auth/login`  | JSON or URL-encoded `email` and `password`             | `200`: `{ ok, redirectTo, user }` and an HTTP-only `payload-token` cookie. `400`: invalid JSON or credentials shape. `303`: native POST success. `401`: invalid credentials. `429`: throttled or locked. `403`: rejected origin or missing editorial role. |
| `POST /manage/auth/logout` | No body; browser requests must have the same origin | `200`: `{ ok: true }` and an expired cookie. `403`: rejected origin.                                                                                                                                                 |
| `GET /termine/:slug/ics`   | Public event slug                                   | `200`: `text/calendar` attachment. `404`: event does not exist or is not public.                                                                                                                                     |
| `GET /health`              | No authentication                                   | `200`: `{ status: "ok" }`. Checks the HTTP process.                                                                                                                                                                  |
| `GET /ready`               | No authentication                                   | `200`: `{ status: "ready" }` after a database query. `503`: `{ status: "unavailable" }`.                                                                                                                             |

Probe responses disable caching. Login errors use
`{ errors: [{ message: "..." }] }`; clients should use the HTTP status rather
than matching message text. Browser auth mutations compare Origin to the request
host, using `X-Forwarded-Host` when a trusted reverse proxy supplies it. Configure
the proxy to overwrite forwarded headers rather than accepting client values.

Payload locks an account after five failed attempts for ten minutes. Public
forms allow five submissions per form and source-address fingerprint in ten minutes,
with a honeypot and field validation. These controls do not constitute a global
API traffic limit; configure that limit at the deployment's reverse proxy.

Session cookies use `HttpOnly` and `SameSite=Lax`. Production HTTPS requests set
`Secure`. Editorial logout revokes the current server session and removes the
browser cookie. Other signed-in devices keep their separate sessions.

Media uploads reject files above 10 MiB through both Payload HTTP parsing and
the Local API. Payload validates restricted file types. This project retains
support for non-image attachments rather than introducing an image-only policy.
Media deletion returns a conflict while a published page or post, its current
draft, site settings, or another content record still references the file; this
check applies to both the editorial workspace and Payload API.
