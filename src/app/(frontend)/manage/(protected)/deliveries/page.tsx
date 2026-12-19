import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { APIError, createLocalReq } from 'payload'
import { assertCourseOrigin } from '@/lib/trustred/courses/settings'
import { retryFormMail, drainFormMail } from '@/lib/trustred/deferred-email'
import { requireEditorialContext, getEditorialPermissions } from '@/lib/trustred/editorial'

async function context() {
  const ctx = await requireEditorialContext()
  if (!getEditorialPermissions(ctx.user).canAccessSettings) redirect('/manage')
  return ctx
}

async function retry(data: FormData) {
  'use server'
  assertCourseOrigin(await headers())
  const { user, payload } = await context()
  const id = Number(data.get('id'))
  const job = await payload.findByID({
    collection: 'form-deliveries',
    id,
    user,
    overrideAccess: false,
  })
  if (data.get('confirmed') !== 'on') redirect('/manage/deliveries?conflict=1')
  try {
    await retryFormMail(await createLocalReq({ user }, payload), id, String(data.get('revision')))
  } catch (error) {
    if (error instanceof APIError && error.status === 409) redirect('/manage/deliveries?conflict=1')
    throw error
  }
  await drainFormMail(payload, job.submission)
  redirect('/manage/deliveries')
}

const labels = {
  queued: 'Wartet',
  sending: 'In Versand',
  skipped: 'Übersprungen',
  uncertain: 'Zustellung unklar',
  failed: 'Fehlgeschlagen',
  delivered: 'An Mailserver übergeben',
}
export default async function Deliveries({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; conflict?: string }>
}) {
  const { payload, user } = await context()
  const params = await searchParams
  const page = Number(params.page)
  const jobs = await payload.find({
    collection: 'form-deliveries',
    overrideAccess: false,
    user,
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    sort: '-id',
    limit: 25,
  })
  return (
    <section className="grid gap-4">
      <h2 className="text-2xl">Formularversand</h2>
      {params.conflict && (
        <p role="alert">Versandauftrag geändert. Bitte aktuellen Stand prüfen.</p>
      )}
      {!jobs.totalDocs && <p>Keine Versandaufträge.</p>}
      {jobs.docs.map((job) => (
        <article key={job.id} className="ff-card grid gap-2">
          <Link
            className="underline"
            href={'/admin/collections/form-submissions/' + job.submission}
          >
            Einreichung #{job.submission}
          </Link>
          <p className="break-all">
            {job.recipient} · {labels[job.status]} · Versuche {job.attempt}
          </p>
          {['failed', 'skipped', 'uncertain'].includes(job.status) && job.attempt > 0 && (
            <form action={retry}>
              <input type="hidden" name="id" value={job.id} />
              <input type="hidden" name="revision" value={job.updatedAt} />
              <label>
                <input type="checkbox" required name="confirmed" /> Zustellung geprüft. Ein erneuter
                Versuch kann eine doppelte Nachricht auslösen.
              </label>
              <button type="submit" className="ff-btn-ghost">
                Erneut versuchen
              </button>
            </form>
          )}
        </article>
      ))}
      {jobs.prevPage && <Link href={'?page=' + jobs.prevPage}>Zurück</Link>}
      {jobs.nextPage && <Link href={'?page=' + jobs.nextPage}>Weiter</Link>}
    </section>
  )
}
