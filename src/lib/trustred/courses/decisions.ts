import { mailBrand, renderCourseMail } from './templates'
import { APIError, type PayloadRequest } from 'payload'
import type { CourseRegistration } from '@/payload-types'
import { suppressConfirmation } from './confirmation-mail'
import { withReviewTransaction } from './transaction'
import { transition } from './transitions'

type Review = Pick<CourseRegistration, 'id' | 'updatedAt' | 'status'> & {
  courseId: number
  action: string
  adminMessage?: string
  internalNotes?: string
}

// Run only inside the command that changed membership. Imports keep their original positions.
export async function renumberWaitlist(req: PayloadRequest, courseId: number) {
  if (!req.transactionID) throw new Error('Waitlist changes require a transaction')
  const { docs } = await req.payload.find({
    collection: 'course-registrations',
    req,
    overrideAccess: true,
    depth: 0,
    where: { course: { equals: courseId }, status: { equals: 'waitlisted' } },
    sort: ['submittedAt', 'id'],
    pagination: false,
    select: { waitingListPosition: true },
  })
  for (const [index, row] of docs.entries()) {
    if (row.waitingListPosition === index + 1) continue
    await req.payload.update({
      collection: 'course-registrations',
      req,
      overrideAccess: true,
      depth: 0,
      id: row.id,
      data: { waitingListPosition: index + 1 },
    })
  }
}

function snapshot(row: CourseRegistration) {
  const { status, waitingListPosition, adminMessage, internalNotes, doubleOptInConfirmedAt } = row
  return { status, waitingListPosition, adminMessage, internalNotes, doubleOptInConfirmedAt }
}

export function reviewRegistration(req: PayloadRequest, input: Review) {
  return withReviewTransaction(req, async (current) => {
    const { id, courseId, action } = input
    if (![id, courseId].every((n) => Number.isSafeInteger(n) && n > 0)) {
      throw new APIError('Ungültige Anmeldung.', 400)
    }
    const { payload, user } = current
    const options = { req: current, overrideAccess: true, depth: 0 }
    const before = await payload.findByID({
      collection: 'course-registrations',
      id,
      ...options,
      disableErrors: true,
    })
    if (!before || before.course !== courseId) throw new APIError('Anmeldung nicht gefunden.', 404)
    if (input.updatedAt !== before.updatedAt || input.status !== before.status) {
      throw new APIError('Die Anmeldung wurde bereits geändert. Bitte neu laden.', 409)
    }
    const next = transition(before.status, action)
    if (!next) throw new APIError('Aktion für diesen Status nicht zulässig.', 409)
    const course = await payload.findByID({ collection: 'courses', id: courseId, ...options })
    const resend = action === 'resend'
    if (!resend && next.status === 'approved') {
      const { totalDocs } = await payload.count({
        collection: 'course-registrations',
        ...options,
        where: { course: { equals: courseId }, status: { equals: 'approved' } },
      })
      if (totalDocs >= course.capacity) throw new APIError('Keine freien Plätze verfügbar.', 409)
    }
    if (action === 'waitlist' && !course.waitingListEnabled) {
      throw new APIError('Die Warteliste ist deaktiviert.', 409)
    }
    const now = new Date().toISOString()
    const manual = before.status === 'submitted'
    if (manual) await suppressConfirmation(current, id, now)
    // Touch updatedAt on an intentional resend so a repeated form cannot send it again.
    let after = await payload.update({
      collection: 'course-registrations',
      id,
      ...options,
      data: resend
        ? { status: before.status }
        : {
            status: next.status,
            waitingListPosition: null,
            reviewedAt: now,
            reviewedBy: user!.id,
            adminMessage: input.adminMessage?.trim() || null,
            internalNotes: input.internalNotes?.trim() || null,
            ...(manual && !before.doubleOptInConfirmedAt ? { doubleOptInConfirmedAt: now } : {}),
          },
    })
    if (resend && after.updatedAt === before.updatedAt) {
      throw new APIError('Bitte warte einen Moment und versuche es erneut.', 409)
    }
    if (!resend && (before.status === 'waitlisted' || next.status === 'waitlisted')) {
      await renumberWaitlist(current, courseId)
      if (next.status === 'waitlisted') {
        after = await payload.findByID({ collection: 'course-registrations', id, ...options })
      }
    }
    const audit = await payload.create({
      collection: 'course-activity',
      ...options,
      data: {
        entityType: 'registration',
        entityId: String(id),
        actor: user!.id,
        occurredAt: now,
        action: resend ? 'registration.resend_email' : 'registration.' + action,
        oldValue: resend ? null : snapshot(before),
        newValue: resend
          ? { event: next.template }
          : {
              ...snapshot(after),
              ...(manual ? { decisionSource: 'manual' } : {}),
            },
      },
    })
    await payload.create({
      collection: 'course-email-outbox',
      ...options,
      data: {
        registration: id,
        eventKey: 'registration_action:' + audit.id,
        templateKey: next.template,
        recipientEmail: after.email,
        ...renderCourseMail(await mailBrand(current), next.template, after, course, {
          message: after.adminMessage,
        }),
        status: 'queued',
        attempt: 0,
        nextAttemptAt: now,
      },
    })
    return after
  }).catch((error: unknown) => {
    // Successful requests have a durable activity record. A rejected request
    // must not change the participant timeline or leak form data into logs.
    if (input.action === 'resend') {
      req.payload.logger.warn(
        {
          event: 'courses.resend_rejected',
          actorId: req.user?.id ?? null,
          status: error instanceof APIError ? error.status : 500,
        },
        'Course resend rejected',
      )
    }
    throw error
  })
}
