# Courses for self-hosted operators

For a standalone transfer, start with [migration and acceptance](COURSES_MIGRATION.md).
Use [deployment](DEPLOYMENT.md) for a clean installation. Back up the database
and media before changing versions. Keep production and rehearsal data separate.

## Open registration

1. Sign in at `/manage/login` with settings access. An organization administrator
   or super administrator can open `/manage/settings/courses`. Start in **Pausiert**.
   Resolve any existing page using the reserved `kurse` slug before enabling.
2. Publish the organization’s approved privacy notice at the top-level
   `/datenschutz` path. Check its public contents and the site’s legal links.
   Configure the public HTTPS origin and SMTP. Use the approved test recipient
   in **Einstellungen** and confirm actual receipt.
3. Start the matching [worker](DEPLOYMENT.md#courses-worker). Check
   **Betriebsbereitschaft** and **Kommunikation**. An open site pauses new
   submissions automatically when [readiness checks](OPERATIONS.md) fail.
4. Under **Kurszugänge**, choose an existing CMS account by email and assign
   the lowest appropriate grant. Viewers inspect lists. Approvers review
   registrations, communication and payments. Course administrators also edit
   courses, grant access and investigate interrupted orders. Settings roles
   retain broader access. Removing a direct grant does not remove other roles.
   Verify the result in a separate session.
5. For production, use free courses and leave test payments off. Paid course
   details may display prices but live checkout and capture are blocked.
   Only use the sandbox on a separate test installation. Reconcile existing
   orders before switching. See [PayPal recovery](DEPLOYMENT.md#paypal-checkout-and-recovery).
6. Choose **Geöffnet** only after verifying prerequisites. Pausing keeps the
   catalogue, existing confirmation, mail and recovery available. To disable,
   pause first, reconcile outstanding work and check the settings page again.

## Publish and share

- In **Kurse**, create a draft with a unique slug, description, venue, local
  start and end, capacity, registration window and waiting-list policy. Check
  the displayed timezone. Choose free registration or enter the fee and
  supported currency. Set the reminder interval if needed.
- Activate the course. Verify the catalogue at `/kurse`, detail at
  `/kurse/<slug>` and registration at `/kurse/<slug>/anmeldung` in a signed-out
  window. Check price, dates, eligibility, available places and disclosure.
- In the page editor add the Courses block, select upcoming or specific courses,
  review the limit and catalogue link, preview and publish. Link an event to
  the corresponding course where applicable. External websites should use
  direct links. Replace iframe embeds and old standalone URLs.
- Public discovery by search engine is optional. Review the sitemap after
  enabling `TRUSTRED_INDEX_COURSES=true`. Keep private links out of navigation.
- Review affected participants before changing or archiving a course. Check
  queued updates after critical changes. Do not remove historical records to
  hide a course.

## Process registrations

1. Participants submit their details and consent without a CMS account. A
   changed price or notice requires a fresh check and consent. Successful
   payment alone does not grant a place.
2. The participant opens their confirmation email and explicitly confirms.
   Use the request-new-link option for expired links. A replacement invalidates
   the earlier link. Never copy a confirmation fragment into a support ticket.
3. Filter **Anmeldungen** by course and status. Check confirmation and payment
   evidence before acting. Choose an available decision, keep internal notes
   separate from recipient-facing text, and review the resulting history.
4. Use **Warteliste** to inspect order. Promote an eligible participant only
   when a place is available. Refresh on a concurrent change. Check the new
   order and queued notification. Cancellation and rejection require a separate
   review of any payment or refund obligation.
5. Check receipt, decision, update and reminder delivery in **Kommunikation**.
   Verify actual receipt before resending uncertain mail. A delivery retry and
   a new registration decision are different actions.

## Reconcile and maintain

Review **Zahlungen** and **Zahlungsabgleich** for open cases, including late
evidence. Claim the investigation first. Follow [the interrupted order
procedure](API.md#investigating-interrupted-paypal-checkout). Keep ambiguous
orders on hold. Record only non-sensitive evidence references.

Use a permitted CSV export for the intended course and filter. Keep the export
time, full-course scope of totals, environment and currency with the file.
Compare live payments separately from sandbox, historical and unknown values.
Discard an interrupted download and repeat it. Protect exports like the
underlying participant records.

Apply [the payment input policy](API.md) only after local approval. Keep the
minimum information necessary for active registrations, confirmation,
investigation and reconciliation. Review backup expiry separately. For service
interruptions see [troubleshooting](TROUBLESHOOTING.md).
