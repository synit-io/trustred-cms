// @vitest-environment node
import { readyCourses, version } from '../helpers/readyCourses'
import {
  enqueueCourseReminders,
  processCourseNotifications,
} from '@/lib/trustred/courses/broadcasts'
import { renderCourseMail } from '@/lib/trustred/courses/templates'
import { sql } from '@payloadcms/db-sqlite'
import { withRegistrationTransaction } from '@/lib/trustred/courses/transaction'
import { createLocalReq, getPayload, type Payload } from 'payload'
import { beforeAll, expect, it } from 'vitest'

import {
  confirmRegistration,
  resendConfirmation,
  submitRegistration,
} from '@/lib/trustred/courses/registration'
import config from '@/payload.config'

let payload: Payload
const request = () => createLocalReq({}, payload)
const input = {
  firstName: 'Jana',
  lastName: 'Muster',
  street: 'Am Tor',
  houseNumber: '1',
  postalCode: '10115',
  city: 'Berlin',
  email: 'Family+tag@example.test',
  disclosureVersion: version,
  consentAccepted: true,
}

beforeAll(async () => {
  payload = await getPayload({ config: await config })
  await payload.updateGlobal({
    slug: 'site-settings',
    data: { smtp: { enabled: true, host: 'smtp.example.test', fromEmail: 'info@example.test' } },
  })
  await payload.updateGlobal({
    slug: 'course-settings',
    data: { mode: 'paused', workerHeartbeatAt: new Date().toISOString() },
  })
  await readyCourses(payload)
  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'open' } })
})

async function course(slug: string) {
  return (
    await payload.create({
      collection: 'courses',
      data: {
        title: 'Erste Hilfe',
        slug,
        description: 'Test',
        location: 'Halle',
        startsAt: '2099-01-01T10:00:00Z',
        endsAt: '2099-01-01T12:00:00Z',
        capacity: 1,
        pricingType: 'free',
        status: 'active',
        revision: 1,
      },
    })
  ).id
}

async function rows(id: number) {
  return (
    await payload.find({
      collection: 'course-registrations',
      depth: 0,
      where: { course: { equals: id } },
      sort: 'id',
      pagination: false,
    })
  ).docs
}

// Local mail sink. Inspect the same private jobs the worker will deliver, never use SMTP.
async function mail(id: number) {
  return (
    await payload.find({
      collection: 'course-email-outbox',
      depth: 0,
      sort: 'id',
      where: { registration: { equals: id } },
    })
  ).docs
}

async function token(id: number) {
  const job = (await mail(id)).find(
    (m) => m.status === 'queued' && m.templateKey === 'double_opt_in_confirmation',
  )
  const value = job?.text?.split('/kurse/bestaetigen#')[1]
  if (!value) throw new Error('Missing confirmation mail')
  return value
}

it('atomically deduplicates normalized submissions across terminal states and permits shared mailboxes', async () => {
  const id = await course('family')
  const variant = { ...input, email: input.email.toLowerCase(), street: ' AM   Tor ', phone: '' }
  const results = await Promise.allSettled([
    submitRegistration(await request(), id, input),
    submitRegistration(await request(), id, variant),
  ])
  expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
  const [first] = await rows(id)
  expect(first).toMatchObject({
    status: 'submitted',
    consentAccepted: true,
    paymentStatus: 'not_required',
  })
  expect(await mail(first.id)).toHaveLength(1)
  await payload.update({
    collection: 'course-registrations',
    id: first.id,
    data: { status: 'cancelled' },
  })
  await expect(submitRegistration(await request(), id, input)).rejects.toMatchObject({
    status: 409,
  })
  await submitRegistration(await request(), id, { ...input, firstName: 'Marie' })
  expect(await rows(id)).toHaveLength(2)
})

it('rejects price changes and full courses, but confirms once after the intake window and capacity change', async () => {
  const id = await course('closing')
  await payload.update({
    collection: 'courses',
    id,
    data: { pricingType: 'paid', feeAmountCents: 1000, feeCurrency: 'EUR' },
  })
  await expect(submitRegistration(await request(), id, input)).rejects.toMatchObject({
    status: 409,
  })
  await payload.update({ collection: 'courses', id, data: { pricingType: 'free' } })
  await submitRegistration(await request(), id, input)
  await submitRegistration(await request(), id, { ...input, firstName: 'Max' })
  const [first, second] = await rows(id)
  await payload.update({
    collection: 'course-registrations',
    id: first.id,
    data: { status: 'approved' },
  })
  await expect(
    submitRegistration(await request(), id, { ...input, firstName: 'Anna' }),
  ).rejects.toMatchObject({ status: 409 })
  await payload.update({ collection: 'courses', id, data: { waitingListEnabled: true } })
  await submitRegistration(await request(), id, { ...input, firstName: 'Anna' })
  await payload.update({
    collection: 'courses',
    id,
    data: { registrationClosesAt: '2000-01-01T00:00:00Z' },
  })
  const value = await token(second.id)
  const results = await Promise.allSettled([
    confirmRegistration(await request(), value),
    confirmRegistration(await request(), value),
  ])
  expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
  await expect(confirmRegistration(await request(), value)).rejects.toMatchObject({ status: 400 })
  expect((await rows(id))[1]).toMatchObject({ status: 'waitlisted', waitingListPosition: 1 })
  const jobs = await mail(second.id)
  expect(jobs.map((x) => x.templateKey)).toEqual([
    'double_opt_in_confirmation',
    'registration_received',
    'waitlisted',
  ])
  expect(jobs[0]).toMatchObject({ status: 'suppressed', text: null })
  await payload.update({ collection: 'courses', id, data: { waitingListEnabled: false } })
  const third = (await rows(id))[2]
  await confirmRegistration(await request(), await token(third.id))
  expect((await rows(id))[2].status).toBe('pending_review')
})

it('requires a new CMS confirmation even when an imported digest would otherwise match', async () => {
  const id = await course('imported')
  await submitRegistration(await request(), id, input)
  const [row] = await rows(id)
  const value = await token(row.id)
  const [job] = await mail(row.id)
  expect(job.html).toContain('/kurse/imported"')
  await payload.update({
    collection: 'course-confirmations',
    where: { registration: { equals: row.id } },
    data: { sourceId: 'legacy', legacyId: 'confirmation' },
  })
  await expect(confirmRegistration(await request(), value)).rejects.toMatchObject({ status: 400 })
  await payload.update({
    collection: 'course-registrations',
    id: row.id,
    data: { doubleOptInRequestedAt: '2000-01-01T00:00:00Z' },
  })
  await resendConfirmation(await request(), id, input.email)
  await confirmRegistration(await request(), await token(row.id))
  expect((await rows(id))[0].status).toBe('pending_review')
})

it('rotates expired paid links under pause without checkout, accepts inactive paid only and sends one receipt', async () => {
  const id = await course('paid')
  await submitRegistration(await request(), id, input)
  const [row] = await rows(id)
  const value = await token(row.id)
  const link = (
    await payload.find({
      collection: 'course-confirmations',
      where: { registration: { equals: row.id } },
    })
  ).docs[0]
  expect(Date.parse(link.expiresAt) - Date.parse(link.issuedAt)).toBe(48 * 3600000)
  await payload.update({
    collection: 'course-registrations',
    id: row.id,
    data: { email: 'other@example.test' },
  })
  await expect(confirmRegistration(await request(), value)).rejects.toMatchObject({ status: 400 })
  await payload.update({
    collection: 'course-registrations',
    id: row.id,
    data: { email: input.email.toLowerCase() },
  })
  await payload.update({ collection: 'courses', id, data: { status: 'archived' } })
  await expect(confirmRegistration(await request(), value)).rejects.toMatchObject({ status: 400 })
  await payload.update({
    collection: 'course-confirmations',
    id: link.id,
    data: { expiresAt: '2000-01-01T00:00:00Z' },
  })
  await payload.update({
    collection: 'course-registrations',
    id: row.id,
    data: { paymentStatus: 'paid', paymentAmountCents: 1200 },
  })
  await expect(confirmRegistration(await request(), value)).rejects.toMatchObject({ status: 400 })
  await resendConfirmation(await request(), id, input.email)
  expect(await mail(row.id)).toHaveLength(1)
  await payload.update({
    collection: 'course-registrations',
    id: row.id,
    data: { doubleOptInRequestedAt: '2000-01-01T00:00:00Z' },
  })
  await payload.updateGlobal({
    slug: 'course-settings',
    data: { mode: 'paused', notificationEmail: 'staff@example.test' },
  })
  try {
    await resendConfirmation(await request(), id, 'missing@example.test')
    await resendConfirmation(await request(), id, input.email)
    const replacement = await token(row.id)
    expect(replacement === value).toBe(false)
    await expect(confirmRegistration(await request(), value)).rejects.toMatchObject({ status: 400 })
    await confirmRegistration(await request(), replacement)
    expect(await rows(id)).toMatchObject([{ status: 'pending_review', paymentAmountCents: 1200 }])
    const jobs = await mail(row.id)
    expect(jobs.map((x) => x.templateKey)).toEqual([
      'double_opt_in_confirmation',
      'double_opt_in_confirmation',
      'registration_received',
      'admin_new_registration',
    ])
    expect(jobs[0]).toMatchObject({ status: 'suppressed', text: null })
    expect((await payload.count({ collection: 'course-payments' })).totalDocs).toBe(0)
  } finally {
    await payload.updateGlobal({
      slug: 'course-settings',
      data: { mode: 'open', notificationEmail: null },
    })
  }
})

it('re-reads eligibility after concurrent repricing before claiming a registration', async () => {
  const id = await course('repriced')
  const other = await request()
  let completing: Promise<unknown> | undefined
  await withRegistrationTransaction(await request(), async (req) => {
    await payload.update({
      collection: 'courses',
      req,
      id,
      data: { pricingType: 'paid', feeAmountCents: 200, feeCurrency: 'EUR' },
    })
    completing = expect(submitRegistration(other, id, input)).rejects.toMatchObject({ status: 409 })
    await new Promise((resolve) => setImmediate(resolve))
  })
  await completing
  expect(await rows(id)).toHaveLength(0)
})

it('rolls back the claim, registration, link and outbox when the audit insert fails', async () => {
  const id = await course('rollback')
  const db = payload.db.drizzle
  const counts = async () =>
    Promise.all(
      (
        [
          'course-reservations',
          'course-registrations',
          'course-confirmations',
          'course-email-outbox',
        ] as const
      ).map(async (collection) => (await payload.count({ collection })).totalDocs),
    )
  const before = await counts()
  await db.run(
    sql`CREATE TRIGGER reject_audit BEFORE INSERT ON course_activity BEGIN SELECT RAISE(ABORT, 'reject audit'); END`,
  )
  try {
    await expect(submitRegistration(await request(), id, input)).rejects.toThrow()
  } finally {
    await db.run(sql`DROP TRIGGER reject_audit`)
  }
  expect(await counts()).toEqual(before)
})

it('limits reissue to twenty eligible submissions per mailbox', async () => {
  const id = await course('limit')
  for (let i = 0; i < 21; i++)
    await submitRegistration(await request(), id, { ...input, firstName: 'Name' + i })
  const past = '2000-01-01T00:00:00.000Z'
  await payload.db.drizzle.run(
    sql`UPDATE course_registrations SET double_opt_in_requested_at=${past} WHERE course_id=${id}`,
  )
  await resendConfirmation(await request(), id, input.email)
  const updated = await rows(id)
  expect(updated.filter((row) => row.doubleOptInRequestedAt !== past)).toHaveLength(20)
}, 20000)

it('rejects a free registration waiting on a course deletion or closing window', async () => {
  for (const change of ['delete', 'close']) {
    const id = await course('race-' + change)
    const other = await request()
    let completing: Promise<unknown> | undefined
    await withRegistrationTransaction(await request(), async (req) => {
      if (change === 'delete') await payload.delete({ collection: 'courses', id, req })
      else
        await payload.update({
          collection: 'courses',
          id,
          req,
          data: { registrationClosesAt: '2000-01-01T00:00:00Z' },
        })
      completing = expect(submitRegistration(other, id, input)).rejects.toMatchObject({
        status: 409,
      })
      await new Promise((resolve) => setImmediate(resolve))
    })
    await completing
    expect(
      (
        await payload.count({
          collection: 'course-reservations',
          where: { course: { equals: id } },
        })
      ).totalDocs,
    ).toBe(0)
  }
})

it('resumes snapshot fanout by cutoff, rechecks approvals and deduplicates replay', async () => {
  const id = await course('broadcast')
  const cutoffAt = '2030-01-01T10:00:00.000Z'
  for (const firstName of ['A', 'B', 'C', 'D'])
    await submitRegistration(await request(), id, { ...input, firstName })
  const members = await rows(id)
  for (const row of members)
    await payload.update({
      collection: 'course-registrations',
      id: row.id,
      data: {
        status: row.firstName === 'C' ? 'pending_review' : 'approved',
        submittedAt: row.firstName === 'D' ? '2030-01-01T10:00:01.000Z' : cutoffAt,
      },
    })
  const snapshot = await payload.findByID({ collection: 'courses', id })
  const event = await payload.create({
    collection: 'course-notifications',
    data: {
      course: id,
      event: 'course_critical_update',
      courseSnapshot: { ...snapshot },
      cutoffAt,
      recipientCount: 0,
      changes: { location: { before: '<Alt>', after: 'Halle' } },
    },
  })
  await payload.update({ collection: 'courses', id, data: { location: 'Revised' } })
  expect(await processCourseNotifications(payload, 1)).toEqual({ done: false, queued: 1 })
  await payload.update({
    collection: 'course-registrations',
    id: members[1].id,
    data: { status: 'cancelled' },
  })
  await payload.update({
    collection: 'course-registrations',
    id: members[2].id,
    data: { status: 'approved' },
  })
  expect(await processCourseNotifications(payload)).toEqual({ done: true, queued: 1 })
  await payload.update({
    collection: 'course-notifications',
    id: event.id,
    data: { cursor: null, completedAt: null, recipientCount: 0 },
  })
  expect(await processCourseNotifications(payload)).toEqual({ done: true, queued: 0 })
  const notices = await payload.find({
    collection: 'course-email-outbox',
    depth: 0,
    sort: 'id',
    where: { templateKey: { equals: 'course_critical_update' } },
  })
  expect(notices.docs.map((row) => row.registration)).toEqual([members[0].id, members[2].id])
  expect(notices.docs[0].html).toContain('&lt;Alt&gt; -&gt; Halle')
  expect(notices.docs[0].text).not.toContain('Revised')
  expect(
    (await payload.findByID({ collection: 'course-notifications', id: event.id })).recipientCount,
  ).toBe(2)
})

it('selects reminder recipients by local day and resumes a bounded run after a sent job', async () => {
  const id = await course('reminders')
  for (const firstName of ['A', 'B', 'C'])
    await submitRegistration(await request(), id, { ...input, firstName })
  const members = await rows(id)
  for (const row of members.slice(0, 2))
    await payload.update({
      collection: 'course-registrations',
      id: row.id,
      data: { status: 'approved' },
    })
  await payload.update({
    collection: 'courses',
    id,
    data: { startsAt: '2098-12-31T23:30:00Z', reminderDaysBefore: 1 },
  })
  const due = new Date('2098-12-31T07:00:00Z')
  expect((await enqueueCourseReminders(payload, new Date('2098-12-30T07:00:00Z'))).queued).toBe(0)
  expect(await enqueueCourseReminders(payload, due, 1)).toEqual({ done: false, queued: 1 })
  const job = (await mail(members[0].id)).at(-1)!
  expect(job).toMatchObject({ templateKey: 'course_reminder', reminderDaysBefore: 1 })
  await payload.update({
    collection: 'course-email-outbox',
    id: job.id,
    data: { status: 'sent', text: null, html: null },
  })
  expect(await enqueueCourseReminders(payload, due, 1)).toEqual({ done: true, queued: 1 })
  expect((await enqueueCourseReminders(payload, due)).queued).toBe(0)
  expect(await mail(members[2].id)).toHaveLength(1)
})

it('limits template content and escapes all dynamic HTML', async () => {
  const id = await course('templates')
  await submitRegistration(await request(), id, { ...input, firstName: '<Marie>' })
  const [registration] = await rows(id)
  const c = await payload.findByID({ collection: 'courses', id })
  const brand = { siteName: 'FF & Team', color: '#871d33', email: 'team@example.test' }
  const person = { ...registration, internalNotes: 'secret' }
  const cases = {
    approved: 'Zusage',
    rejected: 'Rückmeldung zur Anmeldung',
    waitlisted: 'Warteliste',
    promoted: 'Nachgerückt',
    cancelled: 'Anmeldung storniert',
    registration_received: 'Eingang deiner Anmeldung',
    course_cancelled: 'Kurs abgesagt',
    course_reminder: 'Erinnerung',
    course_critical_update: 'Aktualisierung zum Kurs',
    double_opt_in_confirmation: 'Bitte E-Mail-Adresse bestätigen',
    admin_new_registration: 'Neue Anmeldung',
  }
  for (const key of Object.keys(cases) as (keyof typeof cases)[]) {
    const mail = renderCourseMail(brand, key, person, c)
    expect(mail.subject.startsWith(cases[key] + ': ')).toBe(true)
    expect(mail.html).toContain('&lt;Marie&gt;')
    expect(mail.html).toContain('FF &amp; Team')
    expect(mail.html).not.toContain('<Marie>')
    expect(JSON.stringify(mail)).not.toContain('secret')
  }
  const result = renderCourseMail(brand, 'approved', person, c, { message: '<b>Danke</b>' })
  expect(result.html).toContain('&lt;b&gt;Danke&lt;/b&gt;')
  expect(result.text).toContain('<b>Danke</b>')
})
