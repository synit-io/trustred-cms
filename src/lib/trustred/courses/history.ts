import { sql } from '@payloadcms/db-sqlite'
import { APIError, type PayloadRequest } from 'payload'
import { getCoursePermissions } from '@/access/courses'
import type { CourseEmailLog, CourseRegistration } from '@/payload-types'
import { getCourseMode } from './settings'

export const deliveryLabels = {
  queued: 'Vorgemerkt',
  sent: 'Gesendet',
  failed: 'Fehlgeschlagen',
  suppressed: 'Unterdrückt',
}

type Entry = {
  id: number
  source: 'activity' | 'mail'
  at: string
  event: string
  actor: string | null
  legacyActor: string | null
  manual: number | null
  message: string | null
  notes: string | null
  status: CourseRegistration['status'] | null
  position: number | null
  template: string | null
  outcome: CourseEmailLog['deliveryStatus'] | null
  attempt: number | null
}

const size = 50
export function historyPage(value?: string) {
  const page = Number(value)
  return Number.isSafeInteger(page) && page > 0 && Number.isSafeInteger(page * size) ? page : 1
}

export async function registrationDetail(req: PayloadRequest, id: number, page = 1) {
  const { payload } = req
  const { canViewCourses, canReviewCourses } = getCoursePermissions(req.user)
  if (!canViewCourses || (await getCourseMode(payload, req)) === 'disabled')
    throw new APIError('Kein Zugriff.', 403)
  if (!Number.isSafeInteger(id) || id < 1) return null
  const options = { req, depth: 0, overrideAccess: true }
  const selected = await payload.findByID({
    collection: 'course-registrations',
    id,
    ...options,
    disableErrors: true,
    select: {
      course: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      street: true,
      houseNumber: true,
      postalCode: true,
      city: true,
      status: true,
      waitingListPosition: true,
      consentAccepted: true,
      submittedAt: true,
      doubleOptInRequestedAt: true,
      doubleOptInConfirmedAt: true,
      reviewedBy: true,
      legacyReviewerId: true,
      reviewedAt: true,
      updatedAt: true,
      paymentStatus: true,
      paymentAmountCents: true,
      paymentCurrency: true,
      paymentPaidAt: true,
      paymentProvider: true,
      ...(canReviewCourses
        ? { adminMessage: true, internalNotes: true, paymentCaptureId: true }
        : {}),
    },
  })
  if (!selected) return null
  // Payload infers only unconditional selections. These keys are absent for viewers.
  const row: typeof selected &
    Pick<CourseRegistration, 'internalNotes' | 'adminMessage' | 'paymentCaptureId'> = selected
  const course = await payload.findByID({
    collection: 'courses',
    id: Number(row.course),
    ...options,
    select: { title: true, location: true, startsAt: true, endsAt: true, waitingListEnabled: true },
  })
  const reviewer = row.reviewedBy
    ? await payload.findByID({
        collection: 'users',
        id: Number(row.reviewedBy),
        ...options,
        disableErrors: true,
        select: { displayName: true },
      })
    : null
  // The timestamp alone is ambiguous. A staff decision also closes confirmation.
  // Read its evidence independently of the timeline page currently being viewed.
  const [evidence] = await payload.db.drizzle.all<{ source: 'email' | 'manual' }>(sql`
    SELECT CASE WHEN action='registration.double_opt_in_confirmed' THEN 'email' ELSE 'manual' END AS source
    FROM course_activity WHERE entity_type='registration' AND entity_id=${String(id)}
      AND (action='registration.double_opt_in_confirmed' OR json_extract(new_value,'$.decisionSource')='manual')
    ORDER BY occurred_at DESC, id DESC LIMIT 1`)
  // Apply the window after merging both sources. IDs can overlap, including at the same instant.
  // Never return arbitrary imported JSON, recipients, delivery errors or mail bodies.
  const entries = await payload.db.drizzle.all<Entry>(sql`
 SELECT a.id, 'activity' AS source, a.occurred_at AS at, a.action AS event,
 u.display_name AS actor, a.legacy_actor_id AS legacyActor,
 json_extract(a.new_value,'$.decisionSource')='manual' AS manual,
 json_extract(a.new_value,'$.status') AS status,
 json_extract(a.new_value,'$.waitingListPosition') AS position,
 json_extract(a.new_value,'$.event') AS template,
 ${canReviewCourses ? sql`json_extract(a.new_value,'$.adminMessage')` : sql`NULL`} AS message,
 ${canReviewCourses ? sql`json_extract(a.new_value,'$.internalNotes')` : sql`NULL`} AS notes,
 NULL AS outcome, NULL AS attempt
 FROM course_activity a LEFT JOIN users u ON a.actor_id=u.id
 WHERE a.entity_type='registration' AND a.entity_id=${String(id)}
 UNION ALL
 SELECT id,'mail',sent_at,template_key,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,delivery_status,attempt
 FROM course_email_logs WHERE registration_id=${id}
 ORDER BY at DESC,source ASC,id DESC LIMIT ${size + 1} OFFSET ${(page - 1) * size}`)
  return {
    row,
    course,
    reviewer: reviewer?.displayName,
    confirmationSource: evidence?.source,
    entries: entries.slice(0, size),
    hasNext: entries.length > size,
  }
}

export async function deliveryHistory(req: PayloadRequest, page = 1) {
  if (
    !getCoursePermissions(req.user).canReviewCourses ||
    (await getCourseMode(req.payload, req)) === 'disabled'
  )
    throw new APIError('Kein Zugriff.', 403)
  return req.payload.find({
    collection: 'course-email-logs',
    req,
    depth: 0,
    overrideAccess: true,
    limit: size,
    page,
    sort: ['-sentAt', '-id'],
    select: {
      registration: true,
      sentAt: true,
      attempt: true,
      templateKey: true,
      deliveryStatus: true,
    },
  })
}
