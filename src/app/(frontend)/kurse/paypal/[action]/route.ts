import { NextResponse } from 'next/server'
import {
  lifetime,
  paymentOutcome,
  resultCookie,
  signedResult,
} from '@/lib/trustred/courses/payment-result'
import { getPublicOrigin } from '@/lib/trustred/environment'
import { getPayloadClient } from '@/lib/trustred/cms'
import { limitCourseRequest } from '@/lib/trustred/courses/intake-limits'
import { cancelPayment, returnPayment } from '@/lib/trustred/courses/payments'
import { getCourseMode } from '@/lib/trustred/courses/settings'

function reply(message: string, status = 200, delay?: number) {
  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'Content-Type': 'text/plain; charset=utf-8',
    'X-Robots-Tag': 'noindex',
  })
  if (delay) headers.set('Retry-After', String(delay))
  return new Response(message, { status, headers })
}

// Next otherwise delegates HEAD to GET. Probes must never initiate a capture.
export function HEAD() {
  return new Response(null, { status: 405, headers: { Allow: 'GET' } })
}

export async function GET(request: Request, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params
  if (action !== 'return' && action !== 'cancel') return reply('Nicht gefunden.', 404)
  if (
    request.headers.get('purpose') === 'prefetch' ||
    request.headers.get('sec-purpose')?.includes('prefetch')
  )
    return reply('Anfrage abgelehnt.', 400)
  const payload = await getPayloadClient()
  const invalid = () => reply('Ungültige Zahlungsreferenz.', 400)
  try {
    if ((await getCourseMode(payload)) === 'disabled') return reply('Nicht gefunden.', 404)
    const delay = await limitCourseRequest(payload, request.headers, 'paypal-callback')
    if (delay) return reply('Zu viele Anfragen. Bitte versuche es später erneut.', 429, delay)
    // Provider redirects do not require a CMS session. Neither the order ID
    // nor the opaque state alone is sufficient to locate a checkout.
    const params = new URL(request.url).searchParams
    const [state] = params.getAll('state')
    const [order] = params.getAll('token')
    if (
      params.getAll('state').length !== 1 ||
      params.getAll('token').length !== 1 ||
      ![state, order].every((value) => /^[a-zA-Z0-9_-]{1,128}$/.test(value))
    )
      return invalid()
    const payment = await (action === 'return' ? returnPayment : cancelPayment)(
      payload,
      state,
      order,
    )
    if (!payment) return invalid()
    const outcome = paymentOutcome(payment)
    const page = outcome === 'cancelled' || outcome === 'expired' ? 'abbruch' : 'erfolg'
    const destination = new URL('/kurse/zahlung/' + page, getPublicOrigin())
    const response = NextResponse.redirect(destination, 303)
    response.headers.set('Cache-Control', 'private, no-store')
    response.headers.set('Referrer-Policy', 'no-referrer')
    response.cookies.set(resultCookie, signedResult(outcome), {
      httpOnly: true,
      secure: destination.protocol === 'https:',
      sameSite: 'lax',
      path: '/kurse/zahlung',
      maxAge: lifetime,
    })
    return response
  } catch {
    return reply(
      'Der Zahlungsstatus ist vorübergehend nicht verfügbar. Bitte starte keine weitere Zahlung.',
      503,
    )
  }
}
