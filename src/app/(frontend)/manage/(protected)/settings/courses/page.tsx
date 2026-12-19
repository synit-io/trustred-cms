import { EditorForm } from '@/components/trustred/editorial/EditorForm'
import { intakeReadiness } from '@/lib/trustred/courses/readiness'
import { taskNames } from '@/lib/trustred/courses/worker-health'
import { headers } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { APIError } from 'payload'
import { assertCourseOrigin } from '@/lib/trustred/courses/settings'
import { parseMailbox } from '@/lib/trustred/courses/intake'
import { payPalCurrencySupported } from '@/lib/trustred/courses/paypal'
import { getEditorialPermissions, requireEditorialContext } from '@/lib/trustred/editorial'

async function settingsContext() {
  const context = await requireEditorialContext()
  if (!getEditorialPermissions(context.user).canAccessSettings) redirect('/manage')
  return context
}

async function save(form: FormData) {
  'use server'
  assertCourseOrigin(await headers())
  const { payload, user } = await settingsContext()
  const paymentEnvironment = form.get('paymentEnvironment')
  const defaultCurrency = String(form.get('defaultCurrency') ?? '')
    .trim()
    .toUpperCase()
  const recipient = String(form.get('notificationEmail') ?? '').trim()
  const mode = form.get('mode')
  if (
    (mode !== 'open' && mode !== 'paused' && mode !== 'disabled') ||
    (paymentEnvironment !== 'sandbox' && paymentEnvironment !== 'live') ||
    !payPalCurrencySupported(defaultCurrency)
  )
    return 'Bitte Anmeldestatus, PayPal-Umgebung und Währung prüfen.'
  try {
    await payload.updateGlobal({
      slug: 'course-settings',
      user,
      overrideAccess: false,
      data: {
        mode,
        paymentsEnabled: form.get('paymentsEnabled') === 'on',
        paymentEnvironment,
        defaultCurrency,
        notificationEmail: recipient ? parseMailbox(recipient) : null,
      },
    })
  } catch (error) {
    if (error instanceof APIError && error.status < 500)
      return error.message.includes('Einwilligung')
        ? 'Bitte die Benachrichtigungsadresse prüfen.'
        : error.message
    throw error
  }
  redirect('/manage/settings/courses?result=ok')
}

export default async function CourseSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ result?: string }>
}) {
  const { payload, user } = await settingsContext()
  const settings = await payload.findGlobal({
    slug: 'course-settings',
    user,
    overrideAccess: false,
    select: {
      mode: true,
      workerRuns: true,
      paymentsEnabled: true,
      paymentEnvironment: true,
      defaultCurrency: true,
      notificationEmail: true,
    },
  })
  const readiness = await intakeReadiness(payload)
  const runs = settings.workerRuns
  const { result } = await searchParams
  return (
    <section className="ff-card grid gap-4">
      <Link href="/manage/settings">Zurück zu den Einstellungen</Link>
      <h2 className="text-2xl">Kurse und PayPal</h2>
      {result === 'ok' && <p role="status">Kurseinstellungen gespeichert.</p>}
      <aside className="grid gap-2">
        <h3 className="text-xl">Betriebsbereitschaft</h3>
        {readiness.issues.length ? (
          <ul>
            {readiness.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        ) : (
          <p>Voraussetzungen für neue Anmeldungen erfüllt.</p>
        )}
        {runs && typeof runs === 'object' && !Array.isArray(runs) && (
          <ul>
            {Object.entries(taskNames).map(([key, title]) => {
              const run = runs[key] as { at: string; state: string; failedAt?: string } | undefined
              if (!run) return null
              return (
                <li key={key}>
                  {title} ·{' '}
                  {run.state === 'complete'
                    ? 'abgeschlossen'
                    : run.state === 'failed'
                      ? 'fehlgeschlagen'
                      : run.state === 'partial'
                        ? 'noch offen'
                        : 'gestartet'}{' '}
                  · {run.at}
                  {run.failedAt && ' · Letzter Fehler ' + run.failedAt}
                </li>
              )
            })}
          </ul>
        )}
        <Link href="/manage/settings" className="underline">
          SMTP konfigurieren und Verbindung testen
        </Link>
        {settings.mode !== 'disabled' && (
          <>
            <Link href="/manage/courses/communication" className="underline">
              Versand und Rückstände prüfen
            </Link>
            <Link href="/manage/courses/payments" className="underline">
              Zahlungsprüfungen öffnen
            </Link>
          </>
        )}
      </aside>
      <EditorForm
        key={JSON.stringify([
          settings.mode,
          settings.defaultCurrency,
          settings.notificationEmail,
          settings.paymentsEnabled,
          settings.paymentEnvironment,
          result,
        ])}
        className="ff-form-grid"
        action={save}
      >
        <label>
          Kursanmeldung
          <select name="mode" className="ff-input" defaultValue={settings.mode ?? 'disabled'}>
            <option value="disabled">Deaktiviert</option>
            <option value="paused">Pausiert</option>
            <option value="open">Geöffnet</option>
          </select>
        </label>
        <p>
          Zum Öffnen sind ein eingerichteter E-Mail-Versand und ein aktiver Kursdienst erforderlich.
          Pausiere die Anmeldung vor dem Deaktivieren.
        </p>
        <label>
          Benachrichtigung bei neuen Anmeldungen (optional)
          <input
            className="ff-input"
            type="email"
            maxLength={254}
            name="notificationEmail"
            defaultValue={settings.notificationEmail ?? ''}
          />
        </label>
        <label className="grid-cols-[auto_1fr] items-center">
          <input
            type="checkbox"
            name="paymentsEnabled"
            defaultChecked={settings.paymentEnvironment === 'sandbox' && !!settings.paymentsEnabled}
          />
          PayPal-Testzahlungen in der Sandbox zulassen
        </label>
        <p>
          Live-Zahlungen sind gesperrt. Bestehende Zahlungen können geprüft werden. Die Sandbox ist
          nur für isolierte Tests bestimmt. Auf der öffentlichen Website bitte Testzahlungen
          ausgeschaltet lassen.
        </p>
        <label>
          PayPal-Umgebung
          <select
            name="paymentEnvironment"
            className="ff-input"
            defaultValue={settings.paymentEnvironment ?? 'sandbox'}
          >
            <option value="sandbox">Sandbox (Test)</option>
            <option value="live" disabled={settings.paymentEnvironment !== 'live'}>
              Live (gesperrt)
            </option>
          </select>
        </label>
        <label>
          Standardwährung für neue Kurse
          <input
            className="ff-input"
            name="defaultCurrency"
            pattern="[A-Za-z]{3}"
            required
            defaultValue={settings.defaultCurrency ?? 'EUR'}
          />
        </label>
        <button className="ff-btn-accent w-fit" type="submit">
          Kurseinstellungen speichern
        </button>
      </EditorForm>
    </section>
  )
}
