import { sql } from '@payloadcms/db-sqlite'
import type { Payload } from 'payload'
import { openPaymentCase } from './payment-cases'

// Maintenance runs only via an explicitly invoked operator command. Keep
// released orders and finalized registrations auditable after minimization.
export async function retirePaymentInput(payload: Payload, before: string, apply = false) {
  if (
    !Number.isFinite(Date.parse(before)) ||
    new Date(before).toISOString() !== before ||
    Date.parse(before) >= Date.now()
  )
    throw new Error('Expected past UTC cutoff')
  const candidates = sql`SELECT p.id FROM course_payments p
    JOIN course_reservations s ON s.id=p.reservation_id AND s.course_id=p.course_id
    LEFT JOIN course_registrations r ON r.id=p.registration_id
    WHERE p.updated_at < ${before} AND p.reconcile_owner IS NULL
      AND p.source_id IS NULL AND p.legacy_id IS NULL AND p.capture_state_version=1
      AND NOT ${openPaymentCase}
      AND json_extract(p.registration_input,'$.retired') IS NOT 1
      AND (
        (p.status='finalized' AND r.course_id=p.course_id AND r.reservation_id=s.id
          AND r.reserved_registration_id=p.reserved_registration_id
          AND r.payment_status='paid' AND r.payment_capture_id=p.capture_id
          AND r.payment_currency=p.captured_currency AND r.payment_amount_cents=p.captured_amount_cents)
        OR (p.status='requires_review' AND p.resolved_at IS NOT NULL
          AND s.fingerprint='released:' || p.id AND p.registration_id IS NULL AND p.capture_id IS NULL
          AND p.paid_at IS NULL AND NOT EXISTS (SELECT 1 FROM course_registrations linked WHERE linked.reservation_id=s.id))
      )`
  const db = payload.db.drizzle
  if (!apply) {
    const { eligible } = await db.get<{ eligible: number }>(
      sql`SELECT COUNT(*) AS eligible FROM (${candidates})`,
    )
    return { before, eligible, retired: 0 }
  }
  // Selection and mutation share one statement so a concurrent recheck cannot
  // race the terminal-state test. Increment revisions to reject stale forms.
  const rows = await db.all(sql`UPDATE course_payments SET registration_input='{"retired":true}',
    revision=revision+1,updated_at=${new Date().toISOString()}
    WHERE id IN (${candidates} ORDER BY p.id LIMIT 100) RETURNING id`)
  return { before, retired: rows.length }
}
