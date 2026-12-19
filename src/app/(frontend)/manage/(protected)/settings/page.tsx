import { ThemePreview } from '@/components/trustred/ThemePreview'
import { EditorForm } from '@/components/trustred/editorial/EditorForm'
import { editorialFeedback, editorialWrite } from '@/lib/trustred/editorial-write'
import Link from 'next/link'
import { redirect } from 'next/navigation'

import {
  clearDemoData,
  getEditorialPermissions,
  requireEditorialContext,
  saveSiteSettings,
  sendSmtpTestEmail,
} from '@/lib/trustred/editorial'
import { MediaSelectField } from '@/components/trustred/editorial/MediaSelectField'
import { toRelationId } from '@/lib/trustred/page-builder'
import type { SiteSetting } from '@/payload-types'

type Props = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}

function readSearchValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

export default async function ManageSettingsPage({ searchParams }: Props) {
  const { payload, user } = await requireEditorialContext()
  const permissions = getEditorialPermissions(user)

  if (!permissions.canAccessSettings) {
    redirect('/manage')
  }

  const [settings, mediaLibrary] = await Promise.all([
    payload.findGlobal({
      slug: 'site-settings',
      overrideAccess: false,
      user,
    }) as Promise<SiteSetting>,
    payload.find({
      collection: 'media',
      limit: 25,
      depth: 0,
      overrideAccess: false,
      sort: ['filename', 'id'],
      user,
    }),
  ])
  const mediaOptions = mediaLibrary.docs.map((item) => ({
    alt: item.alt,
    category: item.category,
    filename: item.filename ?? `media-${item.id}`,
    id: item.id,
    url: item.thumbnailURL ?? item.url ?? null,
  }))
  const resolvedSearchParams = (await searchParams) ?? {}
  const statusCode = readSearchValue(resolvedSearchParams.status)
  const statusMessages: Record<
    string,
    { message: string; tone: 'danger' | 'success' | 'warning' }
  > = {
    demo_cleared: {
      message: 'Demo-Daten gelöscht. Clean-Starter-Struktur wurde erstellt.',
      tone: 'success',
    },
    saved: { message: 'Einstellungen gespeichert.', tone: 'success' },
    smtp_failed: {
      message: 'SMTP Test fehlgeschlagen. Bitte prüfe die Mail-Einstellungen.',
      tone: 'danger',
    },
    smtp_sent: { message: 'Testnachricht wurde an den Mailserver übergeben.', tone: 'success' },
    smtp_skipped: {
      message:
        'SMTP ist noch nicht vollständig konfiguriert oder deaktiviert. Es wurde keine Testmail versendet.',
      tone: 'warning',
    },
  }
  const status = statusCode ? statusMessages[statusCode] : undefined

  const settingsId = settings.id
  const revision = settings.updatedAt
  async function action(formData: FormData) {
    'use server'
    const { payload, user } = await requireEditorialContext()
    const error = await editorialFeedback(() =>
      editorialWrite(
        payload,
        user,
        { collection: 'site-settings', id: settingsId, revision },
        (req) => saveSiteSettings(payload, user, formData, { req }),
      ),
    )
    if (error) return error
    redirect('/manage/settings?status=saved')
  }

  async function testSmtpAction(formData: FormData) {
    'use server'
    const { payload, user } = await requireEditorialContext()
    const error = await editorialFeedback(() =>
      editorialWrite(
        payload,
        user,
        { collection: 'site-settings', id: settingsId, revision },
        (req) => saveSiteSettings(payload, user, formData, { req }),
      ),
    )
    if (error) return error

    let nextStatus: 'smtp_failed' | 'smtp_sent' | 'smtp_skipped'
    try {
      const result = await sendSmtpTestEmail(
        payload,
        user,
        String(formData.get('smtp.testRecipient') ?? '').trim(),
      )
      nextStatus = result.skipped ? 'smtp_skipped' : 'smtp_sent'
    } catch (error) {
      payload.logger.error({ err: error }, 'SMTP test delivery failed')
      nextStatus = 'smtp_failed'
    }
    redirect(`/manage/settings?status=${nextStatus}`)
  }

  async function clearDemoDataAction() {
    'use server'
    const { payload, user } = await requireEditorialContext()
    await clearDemoData(payload, user)
    redirect('/manage/settings?status=demo_cleared')
  }

  return (
    <EditorForm
      action={action}
      extraActions={{ testSmtpAction, clearDemoDataAction }}
      className="grid gap-6"
    >
      <section className="ff-card">
        <p className="ff-kicker">Globale Einstellungen</p>
        <h2 className="text-3xl">Site Shell</h2>
        <Link className="underline" href="/manage/settings/courses">
          Kurse und PayPal
        </Link>
      </section>

      {status ? (
        <section
          className={`ff-card ${
            status.tone === 'danger'
              ? 'border-status-danger-border bg-status-danger-bg'
              : status.tone === 'warning'
                ? 'border-status-warning-border bg-status-warning-bg'
                : 'border-status-success-border bg-status-success-bg'
          }`}
        >
          <p className="ff-kicker">Status</p>
          <p className="text-sm font-semibold text-neutral-900">{status.message}</p>
        </section>
      ) : null}

      <section className="ff-card">
        <div className="ff-form-grid">
          <label>
            Site Name
            <input
              className="ff-input"
              defaultValue={String(settings.siteName ?? '')}
              name="siteName"
              required
            />
          </label>
          <label>
            Department Name
            <input
              className="ff-input"
              defaultValue={String(settings.departmentName ?? '')}
              name="departmentName"
              required
            />
          </label>
          <label>
            Tagline Primary
            <input
              className="ff-input"
              defaultValue={String(settings.taglinePrimary ?? '')}
              name="taglinePrimary"
            />
          </label>
          <label>
            Tagline Secondary
            <input
              className="ff-input"
              defaultValue={String(settings.taglineSecondary ?? '')}
              name="taglineSecondary"
            />
          </label>
        </div>
      </section>

      <section className="ff-card">
        <div className="ff-form-grid">
          <label>
            Announcement Label
            <input
              className="ff-input"
              defaultValue={String(settings.announcement?.label ?? '')}
              name="announcement.label"
            />
          </label>
          <label>
            Announcement Message
            <textarea
              className="ff-input"
              defaultValue={String(settings.announcement?.message ?? '')}
              name="announcement.message"
              rows={4}
            />
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              defaultChecked={Boolean(settings.announcement?.enabled)}
              name="announcement.enabled"
              type="checkbox"
            />
            Announcement aktiv
          </label>
        </div>
      </section>

      <section className="ff-card">
        <div className="ff-form-grid">
          <ThemePreview
            initial={{
              brandColor: settings.theme?.brandColor ?? '',
              brandColorStrong: settings.theme?.brandColorStrong ?? '',
              surfaceColor: settings.theme?.surfaceColor ?? '',
            }}
          />
        </div>
      </section>

      <section className="ff-card grid gap-4">
        <div>
          <p className="ff-kicker">Logo & Bildmarke</p>
          <h3 className="text-2xl">Kopfzeile und Footer</h3>
          <p className="mt-2 text-sm leading-6 text-neutral-600">
            Ein hochgeladenes Logo ersetzt die Bildmarke neben dem Seitennamen. Empfohlen: PNG oder
            JPG mit mindestens 160 px Höhe, quadratisch oder als Wort-Bild-Marke.
          </p>
        </div>
        <div className="ff-form-grid md:grid-cols-2">
          <MediaSelectField
            defaultValue={toRelationId(settings.theme?.logo) ?? undefined}
            hint="Wird im Header (44 px hoch) und im Footer angezeigt."
            label="Logo"
            name="theme.logo"
            options={mediaOptions}
          />
          <label>
            Bildmarke ohne Logo
            <select
              className="ff-input"
              defaultValue={String(settings.theme?.brandMark ?? 'flame')}
              name="theme.brandMark"
            >
              <option value="flame">Flamme in Brand-Farbe (Standard)</option>
              <option value="none">Keine Bildmarke, nur Seitenname</option>
            </select>
          </label>
        </div>
      </section>

      <section className="ff-card">
        <div className="ff-form-grid">
          <label>
            Join Button Label
            <input
              className="ff-input"
              defaultValue={String(settings.joinButton?.label ?? '')}
              name="joinButton.label"
            />
          </label>
          <label>
            Join Button Href
            <input
              className="ff-input"
              defaultValue={String(settings.joinButton?.href ?? '')}
              name="joinButton.href"
            />
          </label>
          <label>
            Contact Email
            <input
              className="ff-input"
              defaultValue={String(settings.contact?.email ?? '')}
              name="contact.email"
            />
          </label>
          <label>
            Emergency Number
            <input
              className="ff-input"
              defaultValue={String(settings.contact?.emergencyNumber ?? '')}
              name="contact.emergencyNumber"
            />
          </label>
          <label>
            Address
            <textarea
              className="ff-input"
              defaultValue={String(settings.contact?.address ?? '')}
              name="contact.address"
              rows={4}
            />
          </label>
          <label>
            Rechtlicher Name
            <input
              className="ff-input"
              defaultValue={String(settings.legal?.organizationName ?? '')}
              name="legal.organizationName"
            />
          </label>
          <label>
            Verantwortliche Person
            <input
              className="ff-input"
              defaultValue={String(settings.legal?.responsiblePerson ?? '')}
              name="legal.responsiblePerson"
            />
          </label>
          <label>
            Impressumstext
            <textarea
              className="ff-input"
              defaultValue={String(settings.legal?.imprintText ?? '')}
              name="legal.imprintText"
              rows={5}
            />
          </label>
        </div>
      </section>

      <section className="ff-card grid gap-4">
        <div>
          <p className="ff-kicker">SMTP</p>
          <h3 className="text-2xl">E-Mail-Versand</h3>
          <p className="text-sm text-neutral-600">
            Payload nutzt diese SMTP-Daten für Formular-E-Mails sowie Auth-bezogene Systemmails.
            Ohne aktive SMTP-Konfiguration werden keine externen E-Mails versendet.
          </p>
        </div>

        <div className="ff-form-grid">
          <label className="inline-flex items-center gap-2">
            <input
              defaultChecked={Boolean(settings.smtp?.enabled)}
              name="smtp.enabled"
              type="checkbox"
            />
            SMTP aktivieren
          </label>
          <label>
            SMTP Host
            <input
              className="ff-input"
              defaultValue={String(settings.smtp?.host ?? '')}
              name="smtp.host"
              placeholder="smtp.example.com"
            />
          </label>
          <label>
            SMTP Port
            <input
              className="ff-input"
              defaultValue={String(settings.smtp?.port ?? 587)}
              name="smtp.port"
              placeholder="587"
              type="number"
            />
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              defaultChecked={Boolean(settings.smtp?.secure)}
              name="smtp.secure"
              type="checkbox"
            />
            TLS / Secure-Verbindung verwenden
          </label>
          <label>
            Benutzername
            <input
              className="ff-input"
              defaultValue={String(settings.smtp?.username ?? '')}
              name="smtp.username"
            />
          </label>
          <label>
            Passwort
            <input
              className="ff-input"
              defaultValue=""
              name="smtp.password"
              placeholder={
                settings.smtp?.password ? 'Gespeichertes Passwort beibehalten' : 'SMTP Passwort'
              }
              type="password"
            />
          </label>
          <label>
            Absendername
            <input
              className="ff-input"
              defaultValue={String(settings.smtp?.fromName ?? '')}
              name="smtp.fromName"
            />
          </label>
          <label>
            Absender-E-Mail
            <input
              className="ff-input"
              defaultValue={String(settings.smtp?.fromEmail ?? '')}
              name="smtp.fromEmail"
              type="email"
            />
          </label>
        </div>

        <details className="rounded-xl border border-neutral-200 bg-neutral-50 p-4">
          <summary className="cursor-pointer list-none font-semibold text-neutral-900">
            Erweiterte SMTP-Optionen
          </summary>
          <div className="ff-form-grid mt-4">
            <label className="inline-flex items-center gap-2">
              <input
                defaultChecked={Boolean(settings.smtp?.ignoreTLS)}
                name="smtp.ignoreTLS"
                type="checkbox"
              />
              STARTTLS ignorieren
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                defaultChecked={Boolean(settings.smtp?.requireTLS)}
                name="smtp.requireTLS"
                type="checkbox"
              />
              TLS erzwingen
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                defaultChecked={Boolean(settings.smtp?.skipVerify)}
                name="smtp.skipVerify"
                type="checkbox"
              />
              Zertifikatsprüfung überspringen
            </label>
          </div>
        </details>
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
          <label>
            Test-E-Mail an
            <input
              className="ff-input"
              defaultValue={user.email}
              name="smtp.testRecipient"
              placeholder="redaktion@example.com"
              type="email"
            />
          </label>
          <button
            className="ff-btn-ghost w-full md:w-fit"
            data-action="testSmtpAction"
            type="submit"
          >
            Verbindung testen
          </button>
        </div>
      </section>

      <section className="ff-card grid gap-4">
        <div>
          <p className="ff-kicker">Seiten, Banner & Warnungen</p>
          <h3 className="text-2xl">Page Builder, Navigation und Presets</h3>
          <p className="text-sm text-neutral-600">
            Banner und Navigation werden jetzt direkt über die Seitenverwaltung gepflegt. DWD- und
            NINA-Presets bleiben in einem eigenen Arbeitsbereich.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link className="ff-btn-ghost inline-flex" href="/manage/content/pages">
            Zu Seiten und Navigation
          </Link>
          <Link className="ff-btn-ghost inline-flex" href="/manage/warnings">
            Zu den Warn-Presets
          </Link>
        </div>
      </section>

      <section className="ff-card grid gap-4 border-status-danger-border">
        <div>
          <p className="ff-kicker">Demo Daten</p>
          <h3 className="text-2xl">Demo Daten löschen</h3>
          <p className="text-sm text-neutral-700">
            Entfernt bekannte Demo-Einträge und ungenutzte Demo-Medien. Bestehende Seiten und
            Organisations- und Kontakteinstellungen bleiben erhalten. Fehlende Basisseiten,
            Formulare und Warn-Presets werden ergänzt.
          </p>
        </div>
        <button className="ff-btn-danger w-fit" data-action="clearDemoDataAction" type="submit">
          Demo Daten löschen
        </button>
      </section>

      <button className="ff-btn-accent w-fit" type="submit">
        Einstellungen speichern
      </button>
    </EditorForm>
  )
}
