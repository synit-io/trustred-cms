import { isCourseDemo } from '@/lib/trustred/courses/demo'
import { startCheckout } from '@/lib/trustred/courses/checkout'
import { APIError, createLocalReq } from 'payload'
import { getPayloadClient } from '@/lib/trustred/cms'
import { getPublicOrigin } from '@/lib/trustred/environment'
import { parseCourseForm, readCourseBody } from '@/lib/trustred/courses/intake'
import { limitCourseRequest } from '@/lib/trustred/courses/intake-limits'
import {
  confirmRegistration,
  resendConfirmation,
  submitRegistration,
} from '@/lib/trustred/courses/registration'
import { getCourseMode } from '@/lib/trustred/courses/settings'

function reply(message: string, status = 200, delay?: number, refresh = false) {
  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'Content-Type': 'text/plain; charset=utf-8',
  })
  if (refresh) headers.set('X-Course-Refresh', '1')
  if (delay) headers.set('Retry-After', String(delay))
  return new Response(message, { status, headers })
}

export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params
  if (action !== 'create' && action !== 'resend' && action !== 'confirm' && action !== 'paypal')
    return reply('Nicht gefunden.', 404)
  if (request.headers.get('origin') !== getPublicOrigin()) return reply('Anfrage abgelehnt.', 403)
  const payload = await getPayloadClient()
  try {
    const mode = await getCourseMode(payload)
    if (mode === 'disabled') return reply('Nicht gefunden.', 404)
    if ((action === 'create' || action === 'paypal') && mode !== 'open')
      return reply('Die Anmeldung ist pausiert.', 409)
    const form = parseCourseForm(await readCourseBody(request), action)
    const delay = await limitCourseRequest(
      payload,
      request.headers,
      action,
      form.action === 'confirm' ? undefined : form,
    )
    if (delay) return reply('Zu viele Versuche. Bitte versuche es später erneut.', 429, delay)
    const req = await createLocalReq({}, payload)
    if (form.action === 'confirm') {
      await confirmRegistration(req, form.token)
      return reply('Deine E-Mail-Adresse ist bestätigt. Das ist noch keine Platzzusage.')
    }
    if (form.action === 'resend') {
      if (!form.bot) await resendConfirmation(req, form.courseId, form.email)
      return reply(
        'Falls eine offene Anmeldung vorliegt, erhältst du eine E-Mail mit dem Bestätigungslink.',
      )
    }
    if (isCourseDemo()) {
      if (form.bot) return reply('Anfrage abgelehnt.', 400)
      await submitRegistration(
        req,
        form.courseId,
        form.input,
        form.action === 'paypal' ? form.quote : undefined,
      )
      return reply(
        'Demoanmeldung eingegangen. Es wurde weder Geld abgebucht noch eine E-Mail versendet.',
      )
    }
    if (form.action === 'paypal') {
      if (form.bot) return reply('Anfrage abgelehnt.', 400)
      const location = await startCheckout(req, form.courseId, form.input, form.quote)
      if (request.headers.get('accept') === 'application/json') {
        return Response.json(
          { approval: location },
          { headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' } },
        )
      }
      return new Response(null, {
        status: 303,
        headers: {
          Location: location,
          'Cache-Control': 'private, no-store',
          'Referrer-Policy': 'no-referrer',
        },
      })
    }
    if (!form.bot) await submitRegistration(req, form.courseId, form.input)
    return reply(
      'Bitte prüfe dein Postfach und bestätige deine Anmeldung über den Link in der E-Mail.',
    )
  } catch (error) {
    if (error instanceof APIError && error.status < 500) {
      if (error.status === 409 && error.message.startsWith('Datenschutzerklärung geändert'))
        return reply(
          'Datenschutzerklärung geändert. Bitte neu laden und erneut prüfen.',
          409,
          undefined,
          true,
        )
      if (action === 'paypal' && error.status === 409) {
        return reply(
          error.message.startsWith('Der Kurspreis')
            ? 'Preis oder Verfügbarkeit geändert. Bitte lade die Seite neu und prüfe den Preis vor der Bestätigung.'
            : 'Anmeldung nicht verfügbar oder Zahlung bereits begonnen. Bitte kontaktiere den Veranstalter vor einer erneuten Zahlung.',
          409,
          undefined,
          error.message.startsWith('Der Kurspreis'),
        )
      }
      if (error.status === 413) return reply('Anfrage ist zu groß.', 413)
      if (action === 'confirm')
        return reply(
          'Dieser Link ist ungültig oder abgelaufen. Bitte fordere bei Bedarf einen neuen Link an.',
          400,
        )
      return reply(
        'Bitte prüfe deine Angaben, deine Einwilligung und die Verfügbarkeit des Kurses.',
        400,
      )
    }
    payload.logger.error({ event: 'courses.request_failed', action }, 'Course request failed')
    return reply(
      action === 'paypal'
        ? 'Zahlungsstatus unklar. Bitte kontaktiere den Veranstalter vor einer erneuten Zahlung.'
        : 'Bitte versuche es später erneut.',
      503,
    )
  }
}
