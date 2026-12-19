import { mailBrand, renderCourseMail } from './templates'
import { createHash, randomBytes } from 'node:crypto'
import type { PayloadRequest } from 'payload'

import { getPublicOrigin } from '@/lib/trustred/environment'
import type { Course, CourseRegistration } from '@/payload-types'

export function digest(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

// Called under the registration write lock, including for manual decisions.
// Keep the durable event key but erase any actionable link from obsolete jobs.
export async function suppressConfirmation(req: PayloadRequest, registration: number, now: string) {
  const {
    docs: [current],
  } = await req.payload.find({
    collection: 'course-confirmations',
    req,
    depth: 0,
    overrideAccess: true,
    limit: 1,
    where: { registration: { equals: registration } },
  })
  if (current && !current.usedAt && !current.invalidatedAt) {
    await req.payload.update({
      collection: 'course-confirmations',
      req,
      depth: 0,
      overrideAccess: true,
      id: current.id,
      data: { invalidatedAt: now },
    })
  }
  const removed = await req.payload.update({
    collection: 'course-email-outbox',
    req,
    depth: 0,
    overrideAccess: true,
    where: {
      registration: { equals: registration },
      confirmationTokenHash: { exists: true },
      status: { in: ['queued', 'failed'] },
    },
    data: { status: 'suppressed', text: null, html: null, leaseOwner: null, leaseExpiresAt: null },
  })
  if (removed.errors.length) throw new Error('Failed to suppress obsolete confirmation')
  return current
}

type Template =
  'double_opt_in_confirmation' | 'registration_received' | 'waitlisted' | 'admin_new_registration'

async function queue(
  req: PayloadRequest,
  registration: number,
  now: string,
  templateKey: Template,
  recipientEmail: string,
  message: ReturnType<typeof renderCourseMail>,
  confirmationTokenHash?: string,
) {
  const eventKey = ['registration', registration, templateKey, confirmationTokenHash]
    .filter(Boolean)
    .join(':')
  await req.payload.create({
    collection: 'course-email-outbox',
    req,
    depth: 0,
    overrideAccess: true,
    data: {
      registration,
      eventKey,
      templateKey,
      recipientEmail,
      ...message,
      confirmationTokenHash,
      status: 'queued',
      attempt: 0,
      nextAttemptAt: now,
    },
  })
}

export async function issueConfirmation(
  req: PayloadRequest,
  course: Course,
  registration: CourseRegistration,
  now: string,
  reissue = false,
) {
  const previous = reissue ? await suppressConfirmation(req, registration.id, now) : null
  const token = randomBytes(32).toString('base64url')
  const tokenDigest = digest(token)
  const hours = Number(process.env.REGISTRATION_DOUBLE_OPT_IN_TTL_HOURS)
  const expires = new Date(Date.parse(now) + hours * 3600000)
  const expiresAt =
    Number.isFinite(expires.getTime()) && expires.getTime() > Date.parse(now)
      ? expires.toISOString()
      : new Date(Date.parse(now) + 48 * 3600000).toISOString()
  const data = {
    sourceId: null,
    legacyId: null,
    registration: registration.id,
    tokenDigest,
    emailNormalized: registration.email.trim().toLowerCase(),
    issuedAt: now,
    expiresAt,
    invalidatedAt: null,
    usedAt: null,
  }
  if (previous) {
    await req.payload.update({
      collection: 'course-confirmations',
      req,
      depth: 0,
      overrideAccess: true,
      id: previous.id,
      data,
    })
  } else {
    await req.payload.create({
      collection: 'course-confirmations',
      req,
      depth: 0,
      overrideAccess: true,
      data,
    })
  }
  // The fragment never enters HTTP access logs. Only the private outbox holds the link.
  const link = getPublicOrigin() + '/kurse/bestaetigen#' + token
  await queue(
    req,
    registration.id,
    now,
    'double_opt_in_confirmation',
    registration.email,
    renderCourseMail(await mailBrand(req), 'double_opt_in_confirmation', registration, course, {
      link,
    }),
    tokenDigest,
  )
}

export async function queueReceipts(
  req: PayloadRequest,
  course: Course,
  registration: CourseRegistration,
  now: string,
) {
  const { notificationEmail } = await req.payload.findGlobal({
    slug: 'course-settings',
    req,
    overrideAccess: true,
    select: { notificationEmail: true },
  })
  const brand = await mailBrand(req)
  const send = (key: Exclude<Template, 'double_opt_in_confirmation'>, to = registration.email) =>
    queue(req, registration.id, now, key, to, renderCourseMail(brand, key, registration, course))
  await send('registration_received')
  if (registration.status === 'waitlisted') await send('waitlisted')
  if (notificationEmail) await send('admin_new_registration', notificationEmail)
}
