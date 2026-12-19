import { sql } from '@payloadcms/db-sqlite'
import type { PayloadRequest } from 'payload'

// Alias p denotes course_payments. A disposition covers only the specific
// conflicting references investigated, even if an old response is replayed.
export const lateCaptures = sql`(SELECT group_concat(DISTINCT evidence.value ORDER BY evidence.value)
  FROM course_activity a,
    json_each(json_insert(COALESCE(json_extract(a.new_value,'$.observation.additionalCaptures'),'[]'),
      '$[#]',json_extract(a.new_value,'$.observation.captureId'))) evidence
    WHERE a.entity_type='payment' AND a.entity_id=CAST(p.id AS TEXT)
      AND a.action='payment.late_observation' AND evidence.value<>'' AND evidence.value IS NOT p.capture_id
      AND NOT EXISTS (SELECT 1 FROM course_activity d, json_each(d.new_value,'$.captures') done
        WHERE d.entity_type=a.entity_type AND d.entity_id=a.entity_id
        AND d.action='payment.dispose' AND done.value=evidence.value))`

export const openPaymentCase = sql`((p.status='requires_review' AND p.resolved_at IS NULL)
  OR ${lateCaptures} IS NOT NULL)`

export async function paymentCaseDb(req: PayloadRequest) {
  const { db } = req.payload
  if (!req.transactionID) return db.drizzle
  const transaction = db.sessions?.[await req.transactionID]?.db
  if (!transaction) throw new Error('Missing payment transaction')
  return transaction as typeof db.drizzle
}
