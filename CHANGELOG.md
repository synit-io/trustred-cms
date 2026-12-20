# Changelog

Git history, using Conventional Commits and explanatory commit bodies, is the
source of truth for release notes. Dates and releases below describe repository
changes, not deployed instances.

## Unreleased

- Build the German product, project and documentation website from Markdown.
  Publish the verified installer and ZIP to GitHub Pages after promotion.
- Provide a German offline installer for future promotions.
- Add an isolated hourly practice site with a shared editor login, a linked
  course event, free registration, simulated checkout and a waiting list.

- Package an offline setup assistant with approved CMS releases. Prepare a
  fresh Ubuntu VPS with Docker Compose, automatic HTTPS and a private
  first-administrator code. Add a plain-language EU hosting guide.

- Update Payload and its plugins to 3.97.0, Next.js to 16.5.3 and compatible
  runtime and development dependencies. Serialize event edits with course
  writes to prevent SQLite commit failures during concurrent course deletion.

- Start the shared Compose worker by default for form mail and Courses.
  Stop external duplicate schedules before upgrading.
- Rehearse offline import from a synthetic format 1 snapshot before publishing
  a candidate. The archived application supplies no required release artifact.
  Preserve raw KV backups until a verified snapshot is available.

- Separate rolling candidate publication from production promotion. Publish
  `sha-<commit>` first, verify the migration and promote that digest to `latest`
  with explicit approval. Retain the generated candidate and release records.
- Limit production intake to free courses. Live PayPal orders and captures
  are blocked pending verification. Review existing payments by lookup.
- Require migration `20261219_160000_stabilization` and the same image digest for web and worker.
  Check the privacy notice and worker readiness before reopening registrations.
- Add native POST login, interrupted payment investigation, separate revenue
  environments, versioned CSV exports and durable public form delivery.
- Protect editorial revisions, pending uploads and media references. Paginate
  archives and make public course indexing opt-in. See [operations](docs/OPERATIONS.md).

- Switch the Node 26.15.1 container to Debian Bookworm slim after intermittent
  migration crashes on Alpine. Include offline transfer and worker health commands.
- Integrate the optional self-hosted Courses catalogue, signup, email confirmation,
  waitlist, staff review, reports and PayPal recovery. Add course blocks and event
  actions. Deploy the matching migrations and worker before opening registration.
- **Breaking change for standalone Courses.** Replace legacy login, URLs and
  callbacks at cutover. Reconcile outstanding orders before shutdown. Transfer
  approved frozen exports with the offline importer and verify before activation.
  Existing CMS installations start with Courses disabled.
- Add a local Courses demo with simulated payments, suppressed delivery and
  guarded resets. Production images reject demo mode.

- Update the coordinated Payload stack to 3.90.2 and compatible application and
  test dependencies. Add the required password-reset throttling migration,
  preserve peer constraints for GraphQL, ESLint, and TypeScript, and align the
  declared Node/pnpm engines with the installed tooling.
- Preserve production mode in container seeding commands so development schema
  push cannot conflict with migrations. Keep the development user seed password
  compatible with the new minimum-length policy, and close CLI seed connections
  explicitly and set the exit status to prevent an Alpine ARM64 shutdown crash.
- Validate the technical analysis report and record unsupported claims and
  optional proposals separately.
- Encrypt saved SMTP passwords with authenticated encryption and migrate legacy
  credentials without changing their field shape.
- Require the application secret in development as well as production; validate
  partial S3 settings and the configured timezone at startup.
- Reject oversized media, weak new passwords, malformed login JSON, and
  cross-site custom auth requests. Add HTTP security headers and mutation logs.
- Remove unused feed queries, cache repeated feed requests, and handle invalid
  public dates safely.
- Use editable SEO metadata, add a route loading state, recover from login
  network errors, and keep SMTP failure details out of browser URLs.
- Patch vulnerable Next.js and compatible transitive dependencies; audit new
  high and critical advisories in CI while explicitly reporting the reviewed,
  unpatched `braces` build dependency.
- Add liveness/readiness probes, Docker health checking, rollback guidance, API
  documentation, and contribution instructions.
- Isolate test databases from local `.env` data and verify regressions with unit,
  integration, and browser tests.
