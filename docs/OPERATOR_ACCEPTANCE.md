# Operator acceptance checklist

**Blank template for one self-hosted installation.** Copy this section into the operator’s approved records for each site. Keep the master blank. Record evidence for each of the 14 checks in the copy using opaque references. Keep credentials and participant details out of the checklist. Mark an inapplicable item with the reason and the reviewer. Product release approval cannot establish site acceptance.

Use the [migration acceptance checklist](COURSES_MIGRATION.md#installation-acceptance) as the corresponding migration record.

| Field | Record |
| --- | --- |
| Non-sensitive installation label | |
| Date and responsible operator | |
| Previous image digest and backup evidence reference | |
| Legacy source revision, snapshot format, manifest checksum and importer revision (if importing) | |
| CMS commit and matching web and worker image digest | |
| Test evidence and reconciliation reference | |
| Exceptions, impact, owner and follow-up date | |
| Rollback readiness and restore result | |
| Acceptance decision, scope and approver | |

### Operator configuration

- [ ] Inventory registrations, pending input, payment observations, activity, mail and backups. Record purpose, retention period, exceptions and operator approval for each category.
- [ ] Verify the actual SMTP configuration with authorized recipients. Check receipt, retry, bounce or rejection handling where supported, and recovery after downtime.
- [ ] Verify the target proxy, public origin, HTTPS, redirect policy, security headers, callback reachability, health monitoring and log redaction. Review installation-specific disclosure content with the operator.

### Site verification

Record actual mail and payment behavior and sustained workload results on target hardware alongside the relevant checks.

- [ ] Upgrade with Courses disabled preserves content, media and access.
- [ ] Authorized staff can manage courses, grants, decisions, communications and reports. Revoked staff cannot.
- [ ] Free participants register, confirm and reissue links without a CMS account. Verify that live payments remain blocked.
- [ ] Capacity, waiting-list order, transitions, consent and reviewer history reconcile.
- [ ] Restart preserves delivery intent and prevents duplicate capture. Investigate uncertain acknowledgements independently.
- [ ] Recipients, reminders, CSV columns, historical revenue, environment and currency grouping match the approved baseline.
- [ ] Catalogue, new links, CMS blocks, events, legal content and mobile access pass site review.
- [ ] Import results, exceptions, monitoring and recovery are verified by the operator.
- [ ] Demo data stays isolated. Deployment, backups and restoration work without Deno. Verify form retries with Courses disabled.
- [ ] The organization accepts intentional changes and separately authorizes applicable retirement steps.

### Cutover decision

- [ ] **Installation** — Only mark a site accepted when its own evidence is complete. If a check fails, keep cutover on hold or use the rehearsed recovery procedure and repeat affected checks.
