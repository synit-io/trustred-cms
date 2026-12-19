import Link from 'next/link'
import { notFound } from 'next/navigation'
import { deliveryLabels, historyPage, registrationDetail } from '@/lib/trustred/courses/history'
import { participantStates } from '@/lib/trustred/courses/participant-lists'
import { formatManageDateTime as date } from '@/lib/trustred/manage-format'
import { courseContext } from '../../context'
import { RegistrationActions } from '../RegistrationActions'

const events: Record<string, string> = {
  'registration.double_opt_in_requested': 'Bestätigung angefordert',
  'registration.double_opt_in_reissued': 'Neuer Bestätigungslink angefordert',
  'registration.double_opt_in_confirmed': 'E-Mail per Link bestätigt',
  'registration.submitted': 'Anmeldung eingegangen',
  'registration.approve': 'Zugesagt',
  'registration.reject': 'Abgelehnt',
  'registration.cancel': 'Storniert',
  'registration.waitlist': 'Auf die Warteliste gesetzt',
  'registration.promote': 'Nachgerückt',
  'registration.resend_email': 'Statusnachricht erneut vorgemerkt',
  'registration.retry_email': 'Versand erneut angestoßen',
}

export default async function Registration({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ back?: string; timelinePage?: string; result?: string }>
}) {
  const { req, canReviewCourses } = await courseContext()
  const { id } = await params
  if (!/^[1-9]\d*$/.test(id)) notFound()
  const query = await searchParams
  const page = historyPage(query.timelinePage)
  const detail = await registrationDetail(req, Number(id), page)
  if (!detail) notFound()
  const { row, course, reviewer, confirmationSource, entries, hasNext } = detail
  const back =
    typeof query.back === 'string' &&
    /^\/manage\/courses\/(?:registrations|waitlist|communication)(?:\?[^#]*)?$/.test(query.back)
      ? query.back
      : '/manage/courses/registrations'
  const path = (n: number) =>
    '/manage/courses/registrations/' +
    id +
    '?' +
    new URLSearchParams({ back, timelinePage: String(n) })
  const confirmation =
    confirmationSource === 'manual'
      ? 'Manuelle Entscheidung ohne E-Mail-Bestätigung'
      : confirmationSource === 'email'
        ? 'Per E-Mail-Link bestätigt'
        : 'Art der Bestätigung unbekannt'
  const amount =
    row.paymentAmountCents == null
      ? 'Betrag unbekannt'
      : (row.paymentAmountCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }) +
        ' ' +
        (row.paymentCurrency || 'Währung unbekannt')
  return (
    <div className="grid gap-6">
      <section className="ff-card grid gap-3">
        <Link href={back}>Zurück zur Übersicht</Link>
        <h2 className="text-2xl">
          {row.firstName} {row.lastName}
        </h2>
        <strong>
          {participantStates[row.status]}{' '}
          {row.waitingListPosition ? '· Platz ' + row.waitingListPosition : ''}
        </strong>
        <p>
          {row.email} {row.phone && '· ' + row.phone}
        </p>
        <p>
          {row.street} {row.houseNumber}, {row.postalCode} {row.city}
        </p>
        <Link href={'/manage/courses/' + course.id}>{course.title}</Link>
        <p>
          {course.location} · {date(course.startsAt)} – {date(course.endsAt)}
        </p>
        <dl className="grid gap-2 sm:grid-cols-[auto_1fr] sm:gap-x-8">
          <dt>Anmeldung</dt>
          <dd>{date(row.submittedAt)}</dd>
          <dt>Einwilligung</dt>
          <dd>{row.consentAccepted ? 'Erteilt' : 'Nicht erteilt'}</dd>
          <dt>Bestätigung angefordert</dt>
          <dd>{date(row.doubleOptInRequestedAt)}</dd>
          <dt>Bestätigung</dt>
          <dd>
            {row.doubleOptInConfirmedAt
              ? date(row.doubleOptInConfirmedAt) + ' · ' + confirmation
              : 'Nicht bestätigt'}
          </dd>
          <dt>Zahlung</dt>
          <dd>
            {row.paymentStatus === 'paid'
              ? [
                  'Bezahlt',
                  amount,
                  row.paymentProvider,
                  date(row.paymentPaidAt),
                  row.paymentCaptureId,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : 'Nicht erforderlich'}
            {canReviewCourses && row.paymentCaptureId && (
              <Link
                className="ml-2 underline"
                href={
                  '/manage/courses/payments?' +
                  new URLSearchParams({ status: 'all', q: row.paymentCaptureId })
                }
              >
                Zahlungsabgleich
              </Link>
            )}
          </dd>
          <dt>Prüfung</dt>
          <dd>
            {row.reviewedAt
              ? date(row.reviewedAt) +
                ' · ' +
                (reviewer || row.legacyReviewerId || 'Konto nicht verfügbar')
              : 'Ausstehend'}
          </dd>
        </dl>
        {row.adminMessage && <p>Letzte Nachricht · {row.adminMessage}</p>}
        {canReviewCourses && row.internalNotes && <p>Interne Notiz · {row.internalNotes}</p>}
        {query.result === 'saved' && <p role="status">Entscheidung gespeichert.</p>}
        {query.result === 'queued' && <p role="status">E-Mail zum Versand vorgemerkt.</p>}
        {canReviewCourses && (
          <RegistrationActions
            key={row.updatedAt}
            row={row}
            courseId={course.id}
            waitingListEnabled={course.waitingListEnabled}
            returnTo={path(1)}
          />
        )}
      </section>
      <section className="ff-card grid gap-4">
        <h3 className="text-xl">Verlauf der Anmeldung</h3>
        {!entries.length && <p>Keine Einträge auf dieser Seite.</p>}
        <ol className="grid gap-3">
          {entries.map((item) => (
            <li key={item.source + item.id}>
              <strong>
                {date(item.at)} ·{' '}
                {Object.hasOwn(events, item.event) ? events[item.event] : item.event}
              </strong>
              {item.outcome ? (
                <p>
                  {deliveryLabels[item.outcome]} · Versuch {item.attempt}
                </p>
              ) : (
                <p>
                  {item.actor || item.legacyActor || 'System oder unbekanntes Konto'}
                  {item.manual ? ' · Manuelle Entscheidung ohne E-Mail-Bestätigung' : ''}
                </p>
              )}
              {item.status && Object.hasOwn(participantStates, item.status) && (
                <p>
                  {participantStates[item.status]}
                  {item.position ? ' · Platz ' + item.position : ''}
                </p>
              )}
              {item.template && <p>Vorlage · {item.template}</p>}
              {item.message && <p>Nachricht · {item.message}</p>}
              {item.notes && <p>Interne Notiz · {item.notes}</p>}
            </li>
          ))}
        </ol>
        <nav className="flex gap-4" aria-label="Verlauf">
          {page > 1 && <Link href={path(page - 1)}>Zurück</Link>}
          {hasNext && <Link href={path(page + 1)}>Weiter</Link>}
        </nav>
      </section>
    </div>
  )
}
