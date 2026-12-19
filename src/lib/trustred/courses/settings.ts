import { sql } from '@payloadcms/db-sqlite'
import { openPaymentCase, paymentCaseDb } from './payment-cases'
import { intakeReadiness } from './readiness'
import {
  APIError,
  type Payload,
  type PayloadRequest,
  type CollectionSlug,
  type Where,
} from 'payload'

import { getPublicOrigin } from '@/lib/trustred/environment'
import type { CourseSettings } from '@/payload-types'

type CourseMode = CourseSettings['mode']

// Course mutations require the configured browser origin, even without proxy headers.
export function assertCourseOrigin(headers: Pick<Headers, 'get'>) {
  if (
    headers.get('origin') !== getPublicOrigin() ||
    headers.get('sec-fetch-site') === 'cross-site'
  ) {
    throw new APIError('Ungültiger Ursprung der Anfrage.', 403)
  }
}

export async function getCourseMode(payload: Payload, req?: PayloadRequest): Promise<CourseMode> {
  // Management entry only needs the mode, never the restricted settings themselves.
  const settings = await payload.findGlobal({
    slug: 'course-settings',
    select: { mode: true },
    overrideAccess: true,
    req,
  })
  return settings.mode ?? 'disabled'
}

export function courseFeatures(mode: CourseMode) {
  return {
    enabled: mode !== 'disabled',
    acceptsRegistrations: mode === 'open',
    requiresWorker: mode !== 'disabled',
  }
}

export async function assertCourseIntakeReady(req: PayloadRequest) {
  const { issues } = await intakeReadiness(req.payload, req)
  if (issues.length) throw new APIError(issues.join(' '), 400)
}

// Disabling stops the worker. Check only counts inside the settings transaction.
export async function assertNoCourseObligations(req: PayloadRequest) {
  const now = new Date().toISOString()
  const [outstanding] = await (
    await paymentCaseDb(req)
  ).all(sql`SELECT 1 FROM course_payments p WHERE ${openPaymentCase} LIMIT 1`)
  if (outstanding) throw new APIError('Offene Zahlungsprüfungen verhindern die Deaktivierung.', 400)
  const pending: [CollectionSlug, Where][] = [
    [
      'course-payments',
      { and: [{ status: { not_equals: 'finalized' } }, { resolvedAt: { exists: false } }] },
    ],
    ['course-email-outbox', { status: { equals: 'queued' } }],
    ['course-notifications', { completedAt: { exists: false } }],
    [
      'course-confirmations',
      {
        expiresAt: { greater_than: now },
        usedAt: { exists: false },
        invalidatedAt: { exists: false },
      },
    ],
    [
      'course-registrations',
      {
        status: { in: ['submitted', 'pending_review', 'waitlisted', 'approved'] },
        'course.endsAt': { greater_than: now },
      },
    ],
  ]
  for (const [collection, where] of pending) {
    const { totalDocs } = await req.payload.count({ collection, where, req, overrideAccess: true })
    if (totalDocs) {
      throw new APIError('Offene Kursvorgänge verhindern die Deaktivierung.', 400)
    }
  }
}
