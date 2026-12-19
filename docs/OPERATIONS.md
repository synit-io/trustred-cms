# Routine operations

Use [deployment and rollback](DEPLOYMENT.md) for exact installation commands.
Record the image digest, schema migration, site timezone, operator and checks
for each upgrade. Use the same image and database for web and worker. Keep
rehearsal hosts isolated from live SMTP, payment and storage services.

## Each shift and after updates

1. Check web liveness at `/health` and database readiness at `/ready`. Verify
   the configured public origin behind the reverse proxy. Run
   `npm run courses:health` on a source installation or
   `node scripts/course-health.js` in the packaged worker.
2. In Courses settings check the last attempt and most recent failure for each
   job. In **Kommunikation** inspect successful checkpoints, queue depth, oldest
   due message, leases, delivery failures and pending settlements. Investigate
   growing backlog even before a probe fails.
3. Route transitions to unhealthy status to the responsible operator. Group
   repeat alerts by installation and dependency. Resolve only after a successful
   run and verification of the affected deliveries or payments.
4. Check **Formularversand** separately, including sites where Courses is off.
   Review the open payments count and any later evidence on closed transactions.
5. Before restarting a stalled worker, check for active delivery and provider
   requests. Stop gracefully, verify migrations and start one matching worker.
   Compare job times and backlog after two cycles. Escalate unresolved items.

## Intake and scheduling

Run one worker against the same local SQLite directory as the website.
The worker uses a separate empty file suffixed `.worker.sqlite` to coordinate
overlapping runs. All workers must see the same directory and use the same path.
A second invocation skips an active cycle. The operating system releases the
lock on process exit. Do not remove the file while workers are active.
This coordination does not make SMTP exactly-once. Reconcile uncertain
deliveries before resending.

The worker normally runs every five minutes. New registrations require open
mode, a valid public origin, configured SMTP, a published top-level privacy
page, and recent heartbeat, payment, notification and mail checkpoints. The
ten-minute check rejects future timestamps too. A queued course message older
than ten minutes that is due or has a delivery error also blocks intake.
These checks run on the public listing and again inside the reservation
transaction. The page identifier and publication update time bind consent to
the displayed notice. A changed notice requires renewed consent.

The gate leaves the configured mode intact. New intake resumes automatically
after dependencies recover if the site remains open. Set **Pausiert** for a
manual hold during investigation. Existing confirmations, settlement and
recovery can continue. Configuration checks cannot establish actual external
delivery. Monitor terminal failures and test SMTP separately.

| Work per cycle | Limit and recovery |
| --- | --- |
| Payments | Up to 20 due records. Stop starting new lookups after 60 seconds |
| Notifications | Up to 100 recipients per pass. Saved cursors resume the next pass |
| Course mail | Up to 200 jobs. Two sends at once, 90 seconds to start new batches, two-minute claims |
| Form mail | Up to 20 jobs, 30 seconds to start new work. Also runs when Courses is disabled |
| Reminders and maintenance | Daily UTC checkpoints and bounded batches as described in deployment |

Budgets do not interrupt in-flight work. Measure sustained queue age, job
duration and recovery under the installation's expected peak traffic. Avoid
assuming that the batch limit is a guaranteed delivery rate.

### Rehearse slow delivery and recovery

Run `npm run test:int -- tests/int/course-service.int.spec.ts` with the
pinned Node version. This exercises the real scheduler and an isolated SQLite
queue of 36 jobs. Only the clock, payment task and SMTP handoff are simulated.
These numbers exclude database and network overhead.

| Simulated sink | Accepted / attempted | Elapsed per pass | Queue left | Oldest due age |
| --- | --- | --- | --- | --- |
| 30 seconds per message, three passes | 6 / 6 each | 90 s | 30, 24, 18 | 1, 6, 11 min |
| Rejection in one second | 0 / 18 | 9 s | 18 waiting to retry | None due |
| Recovery in 100 ms | 18 / 18 | 0.9 s | 0 | None due |

At most two messages were in flight. Starting at 06:55 UTC, payment checks
started every five minutes and the reminder checkpoint advanced at 07:00 UTC.
New intake paused at the third slow pass and resumed when the queue cleared.
For a site with slower mail or sustained arrivals above drain capacity, pause
registration, correct delivery and verify queue age falls before resuming.
Avoid increasing concurrency without repeating this drill against isolated
infrastructure at the expected load.

A course worker can stop after the SMTP server accepts a message but before
the local acknowledgement commits. An expired two-minute lease permits
automatic redelivery. A stale acknowledgement cannot overwrite the next
owner. If acceptance is uncertain, stop dispatch, compare provider receipt
evidence with message history, and investigate before manually retrying.
Never send a second payment capture to clear a pending checkout. Reconcile
against the original provider order.

## General form mail

Contact, membership and custom forms persist a separate delivery record for
each configured message and recipient in the submission transaction. The web
request attempts an initial batch after commit. Run the worker even with
Courses disabled to resume unfinished work. A form without notification
routing stores the submission without creating delivery jobs.

Open `/manage/deliveries` with settings access. Follow the submission link to
inspect the saved record. A positive SMTP response means handoff to the mail
server. A definite failed attempt can retry with backoff up to five total
attempts. A missing SMTP configuration or invalid recipient is shown as
skipped. A crash during handoff or ambiguous error requires investigation.
After checking provider history, confirm a manual retry only when appropriate.
An invalid destination must be corrected and handled separately. A successful
handoff clears the queued body. Removing a submission also removes its jobs.

## Backups and maintenance

Back up a consistent SQLite snapshot and matching media, record the commit and image digest,
and verify restore on an isolated host. Review outstanding provider effects
before resuming outbound work. Keep restoration evidence and exception owners.
Review [data retention](API.md) and [incident procedures](TROUBLESHOOTING.md)
after changes to mail routing, provider configuration or backup schedules.
