import Link from 'next/link'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { APIError } from 'payload'
import {
  paymentReviews,
  paymentStates,
  reviewPayment,
  type ReviewAction,
} from '@/lib/trustred/courses/payment-review'
import { recheckPayment, investigateOrder } from '@/lib/trustred/courses/payments'
import { formatManageDateTime as date } from '@/lib/trustred/manage-format'
import { courseContext, courseMutationContext, formatFee } from '../context'
import { CourseForm } from '../CourseForm'

const path = '/manage/courses/payments'
const filters = {
  open: 'Offene Prüffälle',
  all: 'Alle Zahlungen',
  resolved: 'Erledigte Prüffälle',
  released: 'Freigegebene Reservierungen',
  ...paymentStates,
}

async function submit(
  id: number,
  revision: number,
  action: ReviewAction | 'lookup' | 'investigate',
  query: string,
  _previous: string,
  form: FormData,
) {
  'use server'
  const { req } = await courseMutationContext(action === 'lookup')
  try {
    if (action === 'investigate') {
      await investigateOrder(
        req,
        id,
        revision,
        String(form.get('order') ?? '').trim(),
        String(form.get('note') ?? ''),
      )
    } else if (action === 'lookup') {
      if (!(await recheckPayment(req, id, revision)))
        return 'Abgleich nicht möglich. Bitte neu laden.'
    } else {
      await reviewPayment(
        req,
        id,
        revision,
        action,
        String(form.get('note') ?? ''),
        String(form.get('captures') ?? ''),
      )
    }
  } catch (error) {
    if (error instanceof APIError && error.status < 500 && error.isPublic) return error.message
    return 'Abgleich fehlgeschlagen. Bitte lade die Seite neu.'
  }
  revalidatePath('/manage/courses', 'layout')
  redirect(path + '?' + query + '&saved=1')
}

function money(amount: number | null | undefined, currency: string | null | undefined) {
  if (amount == null) return 'Unbekannt'
  if (!currency || currency === 'UNKNOWN') return amount + ' Cent (Währung unbekannt)'
  return (amount < 0 ? '-' : '') + formatFee(Math.abs(amount)) + ' ' + currency
}

export default async function Payments({
  searchParams,
}: {
  searchParams: Promise<{
    environment?: string
    q?: string
    status?: string
    page?: string
    saved?: string
  }>
}) {
  const { req, user, canReviewCourses, canManageCourses } = await courseContext()
  if (!canReviewCourses) redirect('/manage/courses')
  const params = await searchParams
  const q = typeof params.q === 'string' ? params.q.trim() : ''
  const status =
    typeof params.status === 'string' && Object.hasOwn(filters, params.status)
      ? params.status
      : 'open'
  const { docs, total, totals, page, pages } = await paymentReviews(
    req,
    q,
    status,
    Number(params.page),
  )
  const environments = new Set([
    'live',
    'sandbox',
    'UNKNOWN',
    ...totals.map((row) => row.environment),
  ])
  const environment =
    typeof params.environment === 'string' && environments.has(params.environment)
      ? params.environment
      : 'live'
  const selectedTotals = totals.filter((row) => row.environment === environment)
  const query = (n: number) =>
    new URLSearchParams({ q, status, environment, page: String(n) }).toString()
  return (
    <div className="grid gap-6">
      <section className="ff-card grid gap-3">
        <h2 className="text-2xl">Zahlungsabgleich</h2>
        <p>
          Gebuchte Bruttobeträge je Währung für die gewählte Umgebung. Die Fallliste zeigt immer
          alle Umgebungen. Erstattungen werden separat geprüft. Den Abgleich mit dem Anbieterbericht
          vor dem Abschluss durchführen.
        </p>
        <form method="get" className="ff-form-grid">
          <input type="hidden" name="q" value={q} />
          <input type="hidden" name="status" value={status} />
          <label>
            Zahlungsumgebung für Summen
            <select className="ff-input" name="environment" defaultValue={environment}>
              {[...environments].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <button className="ff-btn-ghost" type="submit">
            Summen anzeigen
          </button>
        </form>
        {!selectedTotals.length && <p>Keine Zahlungen gebucht.</p>}
        {selectedTotals.map((row) => (
          <p key={[row.provider, row.environment, row.currency].join(':')}>
            {row.provider} · {row.environment} · Einzüge · {money(row.captured, row.currency)} ·
            Bezahlte Anmeldungen · {money(row.registered, row.currency)} · Differenz ·{' '}
            {money(row.captured - row.registered, row.currency)}
          </p>
        ))}
      </section>
      <form method="get" className="ff-card ff-form-grid md:grid-cols-3 md:items-end">
        <input type="hidden" name="environment" value={environment} />
        <label>
          Kurs, Auftrag oder Transaktion
          <input className="ff-input" name="q" defaultValue={q} />
        </label>
        <label>
          Status
          <select className="ff-input" name="status" defaultValue={status}>
            {Object.entries(filters).map(([key, title]) => (
              <option key={key} value={key}>
                {title}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="ff-btn-ghost">
          Suchen
        </button>
      </form>
      {params.saved === '1' && <p role="status">Prüfung gespeichert.</p>}
      <p role="status">
        {total ? total + ' Treffer' : 'Keine Zahlungen gefunden. Bitte prüfe die Filter.'}
      </p>
      {docs.map((row) => {
        const action = (operation: ReviewAction | 'lookup' | 'investigate') =>
          submit.bind(null, row.id, row.revision, operation, query(page))
        return (
          <section className="ff-card grid gap-3 break-words" key={row.id + ':' + row.revision}>
            <h3 className="text-xl">
              {row.courseTitle} · #{row.id} ·{' '}
              {row.released
                ? 'Reservierung freigegeben'
                : row.resolvedAt
                  ? 'Erledigt'
                  : paymentStates[row.status]}
            </h3>
            <p>
              {row.provider} · {row.paymentEnvironment ?? 'Umgebung unbekannt'} · Auftrag{' '}
              {row.orderId || 'unbekannt'} · Erwartet{' '}
              {money(row.expectedAmountCents, row.expectedCurrency)}
            </p>
            <p>
              Einzug · {row.captureId || '–'} · {row.captureStatus || '–'} ·{' '}
              {money(row.capturedAmountCents, row.capturedCurrency)}
            </p>
            <p>
              Letzte Abfrage · {date(row.lastLookupAt)} · {row.observedStatus || '–'} ·{' '}
              {row.observedId || '–'} · {money(row.observedAmount, row.observedCurrency)}
            </p>
            {Boolean(row.lookupFailed) && (
              <p role="alert">
                Anbieter nicht erreichbar. Die angezeigten Daten stammen aus einer früheren Abfrage.
              </p>
            )}
            {row.additional && row.additional !== '[]' && (
              <p>Weitere Transaktionen · {row.additional}</p>
            )}
            {row.lateCaptures && (
              <p role="alert">
                Abweichende verspätete Einzüge · {row.lateCaptures} · Separat mit dem Anbieter
                abgleichen.
              </p>
            )}
            {canManageCourses && row.lateCaptures && (
              <CourseForm
                action={action(row.reviewerId === user.id ? 'dispose' : 'takeLate')}
                label={
                  row.reviewerId === user.id
                    ? 'Abgleich dokumentieren'
                    : 'Verspätete Einzüge übernehmen'
                }
              >
                <input type="hidden" name="captures" value={row.lateCaptures} />
                {row.reviewerId === user.id && (
                  <label>
                    Ergebnis und Belegreferenz für diese Einzüge
                    <textarea name="note" className="ff-input" required maxLength={1000} />
                  </label>
                )}
                <p>Der Abgleich ändert weder die Zahlung noch die Anmeldung.</p>
              </CourseForm>
            )}
            {row.registrationId && (
              <Link
                className="underline"
                href={'/manage/courses/registrations/' + row.registrationId}
              >
                Anmeldung {row.registrationId}
              </Link>
            )}
            {row.reviewReason && <p>Prüfgrund · {row.reviewReason}</p>}
            {!row.released && row.status === 'requires_review' && (
              <p>Zuständig · {row.reviewer || 'Nicht zugewiesen'}</p>
            )}
            {row.resolvedAt && (
              <p>
                Abgeschlossen · {date(row.resolvedAt)} · {row.resolution}
              </p>
            )}
            {!row.resolvedAt &&
              row.provider === 'paypal' &&
              row.orderId &&
              ['finalized', 'requires_review'].includes(row.status) && (
                <CourseForm action={action('lookup')} label="Anbieterstatus prüfen">
                  <p>
                    Fragt den Auftrag ohne weiteren Einzug ab. Eine bestätigte Zahlung kann die
                    Anmeldung abschließen.
                  </p>
                </CourseForm>
              )}
            {canManageCourses &&
              row.status === 'requires_review' &&
              !row.resolvedAt &&
              !row.captureId &&
              !row.canInvestigate && (
                <p role="status">
                  Die Zahlungsreferenz ist unvollständig oder importiert. Bitte mit Anbieter und
                  Buchhaltung klären. Die Reservierung bleibt gesperrt.
                </p>
              )}
            {canManageCourses &&
              Boolean(row.canInvestigate) &&
              row.status === 'requires_review' &&
              !row.resolvedAt &&
              !row.captureId &&
              row.provider === 'paypal' &&
              row.reviewerId === user.id && (
                <CourseForm action={action('investigate')} label="Auftrag prüfen und abgleichen">
                  <p>PayPal-Request-Id · {row.requestId}</p>
                  <p>
                    Bei fehlender Auftragsnummer mit der Anfrage-ID an PayPal wenden. Unklare
                    Zahlungen bleiben gesperrt. Kein neuer Einzug. Nur ein nachweislich aufgehobener
                    Auftrag ohne Einzug gibt die Reservierung frei. Eine bestätigte Zahlung kann die
                    Anmeldung abschließen.
                  </p>
                  <label>
                    PayPal-Auftragsnummer
                    <input
                      className="ff-input"
                      name="order"
                      required
                      defaultValue={row.orderId ?? ''}
                      readOnly={!!row.orderId}
                    />
                  </label>
                  <label>
                    Prüfgrund und Belegreferenz ohne vertrauliche Daten
                    <textarea name="note" className="ff-input" required maxLength={1000} />
                  </label>
                </CourseForm>
              )}
            {canManageCourses &&
              row.status === 'requires_review' &&
              (row.resolvedAt ? (
                !row.released && (
                  <CourseForm action={action('reopen')} label="Prüfung erneut öffnen">
                    <p>Der bisherige Abschluss bleibt im Verlauf.</p>
                  </CourseForm>
                )
              ) : row.reviewerId === user.id ? (
                !row.captureId ? null : (
                  <CourseForm action={action('resolve')} label="Prüfung abschließen">
                    <label>
                      Ergebnis und Belegreferenz ohne vertrauliche Daten
                      <textarea name="note" className="ff-input" required maxLength={1000} />
                    </label>
                    <p>
                      Nur mit eindeutigem Anbieterbeleg möglich. Dieser Schritt storniert keine
                      Anmeldung und löst keine Erstattung aus.
                    </p>
                  </CourseForm>
                )
              ) : (
                <CourseForm action={action('assign')} label="Prüfung übernehmen">
                  <p>Du übernimmst die Verantwortung für diesen Fall.</p>
                </CourseForm>
              ))}
          </section>
        )
      })}
      {pages > 1 && (
        <nav aria-label="Zahlungsseiten" className="flex flex-wrap gap-4">
          {page > 1 && <Link href={path + '?' + query(page - 1)}>Zurück</Link>}
          Seite {page} von {pages}
          {page < pages && <Link href={path + '?' + query(page + 1)}>Weiter</Link>}
        </nav>
      )}
    </div>
  )
}
