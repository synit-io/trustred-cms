// @vitest-environment node
import { expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { families, planCourses, type Data } from '../../scripts/courses/mapping'
import { fixture } from '../fixtures/course-export'

function plan(data: Data) {
  let n = 100
  return planCourses(data, 'source', new Map([['staff', 50]]), () => ++n, new Set(['kurs']))
}

function update(data: Data, family: string, patch: Record<string, unknown>) {
  const row = data[family][0]
  row.value = { ...(row.value as Record<string, unknown>), ...patch }
}

it('maps source identities, provenance, absent pricing, pending input, cursor and deduplication guards', () => {
  const data = fixture()
  const payment = data.pending_paid_registrations[0].value as {
    registrationInput: Record<string, string>
  }
  const fields = payment.registrationInput
  const fingerprint = createHash('sha256')
    .update(
      [
        'courseId',
        'email',
        'firstName',
        'lastName',
        'street',
        'houseNumber',
        'postalCode',
        'city',
        'phone',
      ]
        .map((k) => fields[k].toLowerCase())
        .join('\0'),
    )
    .digest('hex')
  data.pending_paid_registration_fingerprints = [
    { key: ['pending_paid_registration_fingerprints', 'course', fingerprint], value: 'pending' },
  ]
  update(data, 'pending_paid_registrations', { fingerprint })
  expect(Object.keys(data).sort()).toEqual([...families.authoritative].sort())
  const rows = plan(data)
  expect(plan(data)).toEqual(rows)
  const byTable = (table: string) => rows.filter((r) => r.table === table).map((r) => r.values)
  const [course] = byTable('courses')
  expect(course).toMatchObject({ slug: 'kurs-2', pricing_type: 'free', source_id: 'source' })
  const [reg] = byTable('course_registrations')
  expect(reg).toMatchObject({
    reviewed_by_id: 50,
    legacy_reviewer_id: 'staff',
    course_id: course.id,
    consent_accepted: 1,
  })
  expect(byTable('course_activity')[0]).toMatchObject({ entity_id: String(reg.id), actor_id: 50 })
  expect(byTable('course_payments')[0]).toMatchObject({
    registration_id: null,
    order_id: 'ORDER',
    reserved_registration_id: 'reserved',
  })
  const [notice] = byTable('course_notifications')
  expect(JSON.parse(String(notice.cursor))).toMatchObject({
    id: reg.id,
    submittedAt: reg.submitted_at,
  })
  const jobs = byTable('course_email_outbox')
  expect(jobs).toContainEqual(
    expect.objectContaining({
      event_key: 'course_change:' + notice.id + ':' + reg.id,
      status: 'suppressed',
    }),
  )
  expect(jobs).toContainEqual(
    expect.objectContaining({ legacy_id: 'old', status: 'suppressed', text: null, html: null }),
  )
  expect(jobs).toContainEqual(
    expect.objectContaining({
      event_key: ['course_reminder', course.id, course.starts_at, 2, reg.id].join(':'),
      status: 'sent',
    }),
  )
  expect(byTable('course_confirmations')).toEqual([])
})

it.each([
  ['courses', { startsAt: '2025-02-29T12:00:00Z' }],
  ['courses', { capacity: 1.9 }],
  ['registrations', { courseId: 'other' }],
  ['registrations', { consentAccepted: false }],
  ['pending_paid_registrations', { confirmationToken: 'excluded' }],
  ['pending_paid_registrations', { feeCurrency: '$' }],
  ['pending_paid_registrations', { reconcileOwner: 'worker' }],
  ['pending_paid_registrations', { status: 'finalized' }],
  ['course_notification_events', { cursor: { id: 'gone' } }],
  ['email_outbox', { text: 'old confirmation' }],
  ['email_dead_letters', { leaseOwner: 'other' }],
  ['audit_logs', { newValue: 'invalid' }],
] as const)('rejects invalid %s before writing', (family, patch) => {
  const data = fixture()
  update(data, family, patch)
  expect(() => plan(data)).toThrow()
})

it('rejects unknown, duplicate or omitted families with bodies', () => {
  const data = fixture()
  for (const family of [
    'unexpected',
    ...families.excluded,
    ...families.transient,
    ...families.derived,
  ]) {
    expect(() => plan({ ...data, [family]: data.courses })).toThrow(/family/)
  }
  data.courses.push(data.courses[0])
  expect(() => plan(data)).toThrow(/Duplicate/)
})

it('binds paid records, accepts completed owner history and preserves staff action deduplication', () => {
  const data = fixture()
  const paidAt = '2020-01-01T10:01:00.000Z'
  const registration = data.registrations[0].value as Record<string, unknown>
  update(data, 'registrations', {
    paymentProvider: 'paypal',
    paymentStatus: 'paid',
    paymentCaptureId: 'CAPTURE',
    paymentAmountCents: 1500,
    paymentCurrency: 'EUR',
    paymentPaidAt: paidAt,
  })
  update(data, 'pending_paid_registrations', {
    reconcileOwner: 'old',
    registrationInput: registration,
    registrationId: 'reg',
    status: 'finalized',
    capturePaidAt: paidAt,
    capture: {
      orderId: 'ORDER',
      customId: 'pending',
      captureId: 'CAPTURE',
      amountCents: 1500,
      currency: 'EUR',
      status: 'COMPLETED',
    },
  })
  data.email_outbox_events.push({
    key: ['email_outbox_events', 'registration_action:audit'],
    value: 'delivered',
  })
  const rows = plan(data)
  const find = (table: string) => rows.find((r) => r.table === table)!.values
  expect(find('course_payments')).toMatchObject({
    registration_id: find('course_registrations').id,
    reservation_id: find('course_registrations').reservation_id,
  })
  expect(
    rows.some((r) => r.values.event_key === 'registration_action:' + find('course_activity').id),
  ).toBe(true)
  update(data, 'registrations', { paymentCaptureId: 'OTHER' })
  expect(() => plan(data)).toThrow()
})

it('preserves ordered waiting-list membership and rejects ambiguous cursor order', () => {
  const data = fixture()
  update(data, 'registrations', { status: 'waitlisted', waitingListPosition: 1 })
  expect(
    plan(data).find((r) => r.table === 'course_registrations')?.values.waiting_list_position,
  ).toBe(1)
  update(data, 'registrations', { waitingListPosition: 3 })
  expect(() => plan(data)).toThrow(/gap/)
  update(data, 'registrations', { waitingListPosition: 1 })
  data.registrations.reverse()
  expect(() => plan(data)).toThrow(/Unordered/)
})

it.each([
  ['email_outbox', 'queued', 'queued'],
  ['email_dead_letters', 'dead', 'failed'],
] as const)('keeps %s reminder state despite an enqueue-time sent marker', (family, id, status) => {
  const data = fixture()
  const startsAt = '2099-01-01T10:00:00.000Z'
  const eventKey = 'course_reminder:course:' + startsAt + ':2:reg'
  const job = data[family].find((item) => item.key[1] === id)!
  job.value = {
    ...(job.value as object),
    templateKey: 'course_reminder',
    eventKey,
    // Older jobs kept the schedule only in the dated event key.
    ...(status === 'queued' ? { reminder: { courseId: 'course', startsAt, daysBefore: 2 } } : {}),
  }
  data.email_outbox_events.push({ key: ['email_outbox_events', eventKey], value: id })
  const jobs = plan(data).filter((row) => row.values.template_key === 'course_reminder')
  expect(jobs).toHaveLength(1)
  expect(jobs[0].values).toMatchObject({
    status,
    reminder_starts_at: startsAt,
    reminder_days_before: 2,
    attempt: 1,
  })
})

it('does not turn a reminder for an old date into a delivery for the new date', () => {
  const data = fixture()
  data.email_outbox_events.push({
    key: ['email_outbox_events', 'course_reminder:course:2098-12-01T10:00:00.000Z:2:reg'],
    value: 'old-reminder',
  })
  const jobs = plan(data).filter((row) => row.values.template_key === 'course_reminder')
  expect(jobs).toHaveLength(1)
  expect(jobs[0].values.event_key).toContain(':2098-12-01T10:00:00.000Z:')
})

it('rejects duplicate historical participant claims and captures before transfer', () => {
  const data = fixture()
  const original = data.registrations[0].value as Record<string, unknown>
  data.registrations.push({
    key: ['registrations', 'third'],
    value: { ...original, id: 'third', email: 'VISITOR@example.test' },
  })
  expect(() => plan(data)).toThrow(/Duplicate participant claim/)
  const paid = {
    paymentProvider: 'paypal',
    paymentStatus: 'paid',
    paymentCaptureId: 'same',
    paymentAmountCents: 1500,
    paymentCurrency: 'EUR',
    paymentPaidAt: '2020-01-01T10:01:00.000Z',
  }
  update(data, 'registrations', paid)
  data.registrations[2].value = { ...original, ...paid, id: 'third', email: 'other@example.test' }
  expect(() => plan(data)).toThrow(/Conflicting capture/)
})
