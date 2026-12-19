import { APIError, type PayloadRequest } from 'payload'

import type { CourseRegistration } from '@/payload-types'
import { demoDatabase, isCourseDemo } from './demo'
import { digest, issueConfirmation, queueReceipts, suppressConfirmation } from './confirmation-mail'
import { renumberWaitlist } from './decisions'
import { parseMailbox, validateRegistration } from './intake'
import { intakeReadiness } from './readiness'
import { getCourseMode } from './settings'
import { withRegistrationTransaction } from './transaction'
import { isCourseRegistrationOpen } from './validation'

export type RegistrationInput = Pick<
  CourseRegistration,
  | 'firstName'
  | 'lastName'
  | 'email'
  | 'street'
  | 'houseNumber'
  | 'postalCode'
  | 'city'
  | 'phone'
  | 'disclosureVersion'
  | 'consentAccepted'
>

// Match the standalone fingerprint, including registrations in terminal states.
// Checkout and offline imports must use the destination course ID.
export function registrationFingerprint(courseId: number, input: RegistrationInput) {
  const values = [
    input.email,
    input.firstName,
    input.lastName,
    input.street,
    input.houseNumber,
    input.postalCode,
    input.city,
    input.phone ?? '',
  ]
  return digest(
    [courseId, ...values.map((value) => value.trim().toLowerCase().replace(/\s+/g, ' '))].join(
      '\0',
    ),
  )
}

async function isFull(req: PayloadRequest, course: number, capacity: number) {
  const { totalDocs } = await req.payload.count({
    collection: 'course-registrations',
    req,
    overrideAccess: true,
    where: { course: { equals: course }, status: { equals: 'approved' } },
  })
  return totalDocs >= capacity
}

export async function recordRegistrationActivity(
  req: PayloadRequest,
  registration: CourseRegistration,
  action: string,
  occurredAt: string,
) {
  await req.payload.create({
    collection: 'course-activity',
    req,
    depth: 0,
    overrideAccess: true,
    data: {
      entityType: 'registration',
      entityId: String(registration.id),
      action: 'registration.' + action,
      occurredAt,
      oldValue: action === 'double_opt_in_confirmed' ? { status: 'submitted' } : null,
      newValue: {
        status: registration.status,
        waitingListPosition: registration.waitingListPosition ?? null,
      },
    },
  })
}

// The same unique claim spans free submissions and checkouts, even after repricing.
export async function reserveParticipant(
  current: PayloadRequest,
  courseId: number,
  fields: RegistrationInput,
  pricingType: 'paid' | 'free',
) {
  if (!current.transactionID) throw new Error('Reservation requires a write transaction')
  const { payload } = current
  const options = { req: current, depth: 0, overrideAccess: true }
  const course = await payload.findByID({
    collection: 'courses',
    id: courseId,
    ...options,
    disableErrors: true,
  })
  const now = new Date().toISOString()
  if (
    !course ||
    course.pricingType !== pricingType ||
    !isCourseRegistrationOpen(course, Date.parse(now)) ||
    (await getCourseMode(payload, current)) !== 'open' ||
    (!course.waitingListEnabled && (await isFull(current, courseId, course.capacity)))
  ) {
    throw new APIError('Die Anmeldung ist nicht verfügbar.', 409)
  }
  const { issues, version } = await intakeReadiness(payload, current)
  if (issues.length) throw new APIError('Die Anmeldung ist vorübergehend pausiert.', 409)
  if (!isCourseDemo() && fields.disclosureVersion !== version)
    throw new APIError('Datenschutzerklärung geändert. Bitte neu laden und erneut prüfen.', 409)
  const fingerprint = registrationFingerprint(courseId, fields)
  const claim = await payload.count({
    collection: 'course-reservations',
    req: current,
    overrideAccess: true,
    where: { course: { equals: courseId }, fingerprint: { equals: fingerprint } },
  })
  if (claim.totalDocs) throw new APIError('Diese Anmeldung ist bereits vorhanden.', 409)
  const reservation = await payload.create({
    collection: 'course-reservations',
    ...options,
    data: { course: courseId, fingerprint },
  })

  return { course, reservation, now }
}

export function submitRegistration(
  req: PayloadRequest,
  courseId: number,
  input: RegistrationInput,
  demoQuote?: { amountCents: number; currency: string },
) {
  const fields = validateRegistration(input)
  const demo = isCourseDemo()
  if (demo) demoDatabase()
  if ((demo && !fields.email.endsWith('@example.test')) || (demoQuote && !demo))
    throw new APIError('Ungültige Demoanmeldung.', 400)
  return withRegistrationTransaction(req, async (current) => {
    const { payload } = current
    const options = { req: current, depth: 0, overrideAccess: true }
    const { course, reservation, now } = await reserveParticipant(
      current,
      courseId,
      fields,
      demoQuote ? 'paid' : 'free',
    )
    if (demo) {
      const marker = await payload.count({
        collection: 'course-activity',
        ...options,
        where: { entityType: { equals: 'demo' }, action: { equals: 'demo.seed' } },
      })
      if (!marker.totalDocs) throw new APIError('Demo nicht eingerichtet.', 409)
      if (demoQuote) {
        const settings = await payload.findGlobal({ slug: 'course-settings', ...options })
        if (
          !settings.paymentsEnabled ||
          settings.paymentEnvironment !== 'sandbox' ||
          course.feeAmountCents !== demoQuote.amountCents ||
          (course.feeCurrency || settings.defaultCurrency) !== demoQuote.currency
        )
          throw new APIError('Ungültige Demozahlung.', 409)
      }
    }
    const wait =
      demo && course.waitingListEnabled && (await isFull(current, course.id, course.capacity))
    const registration = await payload.create({
      collection: 'course-registrations',
      ...options,
      data: {
        ...fields,
        course: courseId,
        reservation: reservation.id,
        status: demo ? (wait ? 'waitlisted' : 'pending_review') : 'submitted',
        doubleOptInConfirmedAt: demo ? now : null,
        paymentStatus: demoQuote ? 'paid' : 'not_required',
        ...(demoQuote
          ? {
              paymentAmountCents: demoQuote.amountCents,
              paymentCurrency: demoQuote.currency,
              paymentProvider: 'demo' as const,
              paymentPaidAt: now,
            }
          : {}),
        submittedAt: now,
        doubleOptInRequestedAt: now,
      },
    })
    if (demo) {
      if (wait) await renumberWaitlist(current, course.id)
      await recordRegistrationActivity(current, registration, 'demo_submitted', now)
      return
    }
    await issueConfirmation(current, course, registration, now)
    await recordRegistrationActivity(current, registration, 'double_opt_in_requested', now)
  })
}

export function resendConfirmation(req: PayloadRequest, courseId: number, address: string) {
  const email = parseMailbox(address)
  return withRegistrationTransaction(req, async (current) => {
    const { payload } = current
    const options = { req: current, depth: 0, overrideAccess: true }
    const course = await payload.findByID({
      collection: 'courses',
      id: courseId,
      ...options,
      disableErrors: true,
    })
    if (!course) return
    const now = new Date().toISOString()
    const { docs } = await payload.find({
      collection: 'course-registrations',
      ...options,
      limit: 20,
      sort: ['doubleOptInRequestedAt', 'id'],
      where: {
        course: { equals: courseId },
        status: { equals: 'submitted' },
        email: { equals: email },
        doubleOptInConfirmedAt: { exists: false },
        doubleOptInRequestedAt: {
          less_than_equal: new Date(Date.parse(now) - 60_000).toISOString(),
        },
      },
    })
    for (const match of docs) {
      const updated = await payload.update({
        collection: 'course-registrations',
        ...options,
        id: match.id,
        data: { doubleOptInRequestedAt: now },
      })
      await issueConfirmation(current, course, updated, now, true)
      await recordRegistrationActivity(current, updated, 'double_opt_in_reissued', now)
    }
  })
}

export function confirmRegistration(req: PayloadRequest, token: string) {
  const invalid = () => new APIError('Der Bestätigungslink ist ungültig oder abgelaufen.', 400)
  return withRegistrationTransaction(req, async (current) => {
    if (!/^[\w-]{43}$/.test(token)) throw invalid()
    const { payload } = current
    const options = { req: current, depth: 0, overrideAccess: true }
    const {
      docs: [link],
    } = await payload.find({
      collection: 'course-confirmations',
      ...options,
      limit: 1,
      where: { tokenDigest: { equals: digest(token) } },
    })
    const now = new Date().toISOString()
    if (
      !link ||
      link.sourceId ||
      link.legacyId ||
      link.usedAt ||
      link.invalidatedAt ||
      !(Date.parse(link.expiresAt) > Date.parse(now))
    )
      throw invalid()
    const registration = await payload.findByID({
      collection: 'course-registrations',
      ...options,
      disableErrors: true,
      id: typeof link.registration === 'number' ? link.registration : link.registration.id,
    })
    if (
      !registration ||
      registration.status !== 'submitted' ||
      registration.doubleOptInConfirmedAt ||
      registration.email.trim().toLowerCase() !== link.emailNormalized
    )
      throw invalid()
    const course = await payload.findByID({
      collection: 'courses',
      ...options,
      disableErrors: true,
      id: typeof registration.course === 'number' ? registration.course : registration.course.id,
    })
    if (!course || (course.status !== 'active' && registration.paymentStatus !== 'paid'))
      throw invalid()
    const wait =
      course.status === 'active' &&
      course.waitingListEnabled &&
      (await isFull(current, course.id, course.capacity))
    await payload.update({
      collection: 'course-confirmations',
      ...options,
      id: link.id,
      data: { usedAt: now },
    })
    await suppressConfirmation(current, registration.id, now)
    let updated = await payload.update({
      collection: 'course-registrations',
      ...options,
      id: registration.id,
      data: {
        status: wait ? 'waitlisted' : 'pending_review',
        waitingListPosition: null,
        doubleOptInConfirmedAt: now,
      },
    })
    if (wait) {
      await renumberWaitlist(current, course.id)
      updated = await payload.findByID({
        collection: 'course-registrations',
        ...options,
        id: registration.id,
      })
    }
    await recordRegistrationActivity(current, updated, 'double_opt_in_confirmed', now)
    await recordRegistrationActivity(current, updated, 'submitted', now)
    await queueReceipts(current, course, updated, now)
  })
}
