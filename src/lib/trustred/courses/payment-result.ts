import { createHmac, timingSafeEqual } from 'node:crypto'
import { getPayloadSecret } from '../environment'
import type { CoursePayment } from '@/payload-types'

export const resultCookie = 'course-payment-result'
export const lifetime = 120

const messages = {
  success: 'Zahlung abgeschlossen. Bitte prüfe dein Postfach. Das ist noch keine Platzzusage.',
  cancelled: 'Zahlung abgebrochen. Du kannst zum Kursangebot zurückkehren.',
  expired: 'Der Zahlungslink ist abgelaufen. Bitte beginne die Anmeldung erneut.',
  pending: 'Zahlung ausstehend. Bitte warte auf eine Nachricht und starte keine weitere Zahlung.',
  review: 'Die Zahlung muss vom Team geprüft werden. Bitte starte keine weitere Zahlung.',
}

export function paymentOutcome(payment: CoursePayment) {
  if (payment.status === 'finalized') return 'success'
  if (payment.resolvedAt && !payment.captureId && !payment.paidAt) {
    if (payment.resolution === 'Zahlung abgebrochen.') return 'cancelled'
    if (payment.resolution === 'Zahlung abgelaufen.') return 'expired'
  }
  return payment.status === 'requires_review' ? 'review' : 'pending'
}

// Display only. Never put an order, confirmation or participant ID in the redirect.
export function signedResult(
  outcome: keyof typeof messages,
  expires = Date.now() + lifetime * 1000,
) {
  const value = outcome + '.' + expires
  return (
    value +
    '.' +
    createHmac('sha256', getPayloadSecret())
      .update(resultCookie + ':' + value)
      .digest('base64url')
  )
}

export function resultMessage(value: string | undefined, aborted: boolean) {
  if (!value) return null
  const [status, expires] = value.split('.')
  if (!Object.hasOwn(messages, status) || !(Number(expires) > Date.now())) return null
  const outcome = status as keyof typeof messages
  if (aborted !== (outcome === 'cancelled' || outcome === 'expired')) return null
  const expected = Buffer.from(signedResult(outcome, Number(expires)))
  const received = Buffer.from(value)
  return expected.length === received.length && timingSafeEqual(expected, received)
    ? messages[outcome]
    : null
}
