import { taskNames } from '@/lib/trustred/courses/worker-health'
import Link from 'next/link'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { APIError } from 'payload'

import { deliveryHistory, deliveryLabels, historyPage } from '@/lib/trustred/courses/history'
import { courseOperations } from '@/lib/trustred/courses/operations'
import { retryFailedEmail } from '@/lib/trustred/courses/outbox'
import { formatManageDateTime as date } from '@/lib/trustred/manage-format'
import { courseContext, courseMutationContext } from '../context'
import { CourseForm } from '../CourseForm'

const path = '/manage/courses/communication'

async function retry(id: number, updatedAt: string) {
  'use server'
  const { req } = await courseMutationContext(true)
  try {
    await retryFailedEmail(req, id, updatedAt)
  } catch (error) {
    if (error instanceof APIError && error.status < 500 && error.isPublic) return error.message
    return 'Erneuter Versuch fehlgeschlagen. Bitte lade die Seite neu.'
  }
  revalidatePath(path)
  redirect(path + '?queued=1')
}

export default async function Communication({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; logPage?: string; queued?: string }>
}) {
  const { req, canReviewCourses } = await courseContext()
  if (!canReviewCourses) redirect('/manage/courses')
  const params = await searchParams
  const page = historyPage(params.page)
  const logPage = historyPage(params.logPage)
  const logs = await deliveryHistory(req, logPage)
  const link = (failed: number, history: number) => path + '?page=' + failed + '&logPage=' + history
  const { runs, staleTasks, counts, oldestMinutes, failures, totalFailures, totalPages } =
    await courseOperations(req, page)
  const metrics = [
    ['Letztes Lebenszeichen', date(runs.workerHeartbeatAt)],
    ['Versandlauf', date(runs.workerDrainAt)],
    ['Zahlungsabgleich', date(runs.workerPaymentsAt)],
    ['Kursänderungen', date(runs.workerNotificationsAt)],
    ['Erinnerungen · letzter abgeschlossener Termin', date(runs.workerRemindersAt)],
    ['Bereinigung · letzter abgeschlossener Termin', date(runs.workerRetentionAt)],
    ['In der Warteschlange', counts.queued],
    ['Davon in Bearbeitung', counts.leased],
    ['Älteste fällige E-Mail', oldestMinutes === null ? 'Keine' : oldestMinutes + ' Min.'],
    ['Endgültig fehlgeschlagen', totalFailures],
    ['Ausstehende Zahlungsabschlüsse', counts.settlements],
    ['Zahlungen zur Prüfung', counts.review],
  ]
  return (
    <div className="grid gap-6">
      <section className="ff-card grid gap-4">
        <Link href="/manage/courses">Zurück zu den Kursen</Link>
        <h2 className="text-2xl">Versand und Kursdienst</h2>
        {staleTasks.length > 0 && (
          <p role="alert">
            Bitte prüfe den Kursdienst. Fehlende oder ungültige Zeitangaben für{' '}
            {staleTasks.map((task) => taskNames[task]).join(', ')}.
          </p>
        )}
        <dl className="grid gap-2 sm:grid-cols-[auto_1fr] sm:gap-x-8">
          {metrics.map(([label, value]) => (
            <div className="contents" key={label}>
              <dt className="font-semibold">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="ff-card grid gap-4">
        <h3 className="text-xl">Fehlgeschlagene E-Mails</h3>
        {params.queued === '1' && <p role="status">E-Mail erneut zum Versand vorgemerkt.</p>}
        {!failures.length && <p>Keine fehlgeschlagenen E-Mails auf dieser Seite.</p>}
        {failures.map((job) => (
          <CourseForm
            key={job.id}
            label="Erneut versuchen"
            action={retry.bind(null, job.id, job.updatedAt)}
          >
            <p>
              Auftrag {job.id} · Anmeldung{' '}
              {typeof job.registration === 'number' ? job.registration : job.registration.id} ·{' '}
              {job.templateKey} · {job.attempt} Versuche · {date(job.failedAt)}
            </p>
            <label className="grid-cols-[auto_1fr] items-center">
              <input type="checkbox" required />
              Ich habe die Ursache geprüft. Ein erneuter Versuch kann zu einer doppelten Zustellung
              führen.
            </label>
          </CourseForm>
        ))}
        <nav className="flex gap-4" aria-label="Versandfehler">
          {page > 1 && <Link href={link(page - 1, logPage)}>Zurück</Link>}
          {page < totalPages && <Link href={link(page + 1, logPage)}>Weiter</Link>}
        </nav>
      </section>
      <section className="ff-card grid gap-4">
        <h3 className="text-xl">Versandverlauf</h3>
        {!logs.docs.length && <p>Keine Einträge auf dieser Seite.</p>}
        <ol className="grid gap-3">
          {logs.docs.map((log) => {
            const id = typeof log.registration === 'number' ? log.registration : log.registration.id
            return (
              <li key={log.id}>
                <Link
                  href={
                    '/manage/courses/registrations/' +
                    id +
                    '?back=' +
                    encodeURIComponent(link(page, logPage))
                  }
                >
                  Anmeldung {id}
                </Link>
                <p>
                  {date(log.sentAt)} · {log.templateKey} · {deliveryLabels[log.deliveryStatus]} ·
                  Versuch {log.attempt}
                </p>
              </li>
            )
          })}
        </ol>
        <nav className="flex gap-4" aria-label="Versandverlauf">
          {logPage > 1 && <Link href={link(page, logPage - 1)}>Zurück</Link>}
          {logs.hasNextPage && <Link href={link(page, logPage + 1)}>Weiter</Link>}
        </nav>
      </section>
    </div>
  )
}
