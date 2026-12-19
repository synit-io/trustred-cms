import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Data } from '../../scripts/courses/mapping'

export function fixture(): Data {
  const createdAt = '2020-01-01T10:00:00.000Z'
  const course = {
    id: 'course',
    title: 'Kurs',
    description: 'Test',
    location: 'Berlin',
    startsAt: '2099-01-01T10:00:00.000Z',
    endsAt: '2099-01-01T12:00:00.000Z',
    capacity: 8,
    status: 'active',
    waitingListEnabled: true,
    reminderDaysBefore: 2,
    createdAt,
  }
  const email = 'staff@example.test'
  const input = {
    courseId: 'course',
    firstName: 'Test',
    lastName: 'Person',
    street: 'Testweg',
    houseNumber: '1',
    postalCode: '10115',
    city: 'Berlin',
    phone: '',
    email: 'visitor@example.test',
    consentAccepted: true,
  }
  const delivery = {
    registrationId: 'reg',
    templateKey: 'course_critical_update',
    recipientEmail: input.email,
    subject: 'Test',
    attempt: 1,
  }
  const job = {
    ...delivery,
    text: 'Test https://old.example.test/courses/course',
    html: '<a href="https://old.example.test/courses/course">Test</a>',
    nextAttemptAt: createdAt,
    createdAt,
  }
  const value = (family: string, id: string, fields: object) => [
    { key: [family, id], value: { id, ...fields } },
  ]
  return {
    users: value('users', 'staff', {
      email,
      emailNormalized: email,
      role: 'viewer',
      authVersion: 1,
      active: true,
      createdAt,
    }),
    bootstrap: [{ key: ['bootstrap', 'initial_admin', email], value: true }],
    courses: value('courses', 'course', course),
    registrations: [
      ...value('registrations', 'reg', {
        ...input,
        submittedAt: createdAt,
        status: 'approved',
        reviewedBy: 'staff',
        reviewedAt: createdAt,
        doubleOptInConfirmedAt: createdAt,
      }),
      ...value('registrations', 'submitted', {
        ...input,
        email: 'pending@example.test',
        submittedAt: createdAt,
        status: 'submitted',
      }),
    ],
    pending_paid_registrations: value('pending_paid_registrations', 'pending', {
      courseId: 'course',
      registrationId: 'reserved',
      registrationInput: { ...input, email: 'paid@example.test' },
      paypalOrderId: 'ORDER',
      feeAmountCents: 1500,
      feeCurrency: 'EUR',
      status: 'checkout_created',
      createdAt,
      expiresAt: '2020-01-01T11:00:00.000Z',
    }),
    course_notification_events: [
      {
        key: ['course_notification_events', createdAt, 'notice'],
        value: {
          id: 'notice',
          course,
          createdAt,
          actorUserId: 'staff',
          event: 'course_critical_update',
          changes: { location: { before: 'Bonn', after: 'Berlin' } },
          cursor: { submittedAt: createdAt, id: 'reg' },
          recipientCount: 1,
        },
      },
    ],
    course_reminders_sent: [{ key: ['course_reminders_sent', 'course', 2, 'reg'], value: true }],
    audit_logs: value('audit_logs', 'audit', {
      entityType: 'registration',
      entityId: 'reg',
      action: 'registration.approve',
      actorUserId: 'staff',
      createdAt,
    }),
    email_logs: value('email_logs', 'log', {
      ...delivery,
      deliveryStatus: 'sent',
      sentAt: createdAt,
    }),
    email_outbox: [
      ...value('email_outbox', 'old', {
        ...delivery,
        registrationId: 'submitted',
        recipientEmail: 'pending@example.test',
        templateKey: 'double_opt_in_confirmation',
        createdAt,
        nextAttemptAt: createdAt,
      }),
      ...value('email_outbox', 'queued', job),
    ],
    email_dead_letters: value('email_dead_letters', 'dead', { ...job, failedAt: createdAt }),
    email_outbox_events: [
      { key: ['email_outbox_events', 'course_change:notice:reg'], value: 'sent' },
    ],
  }
}

// Fixed test records only. The CMS accepts an offline snapshot and never reads legacy KV.
export function writeTransferFixture(directory: string) {
  mkdirSync(directory)
  const families = Object.entries(fixture()).map(([family, rows]) => {
    const body = rows
      .map((row) => JSON.stringify({ ...row, versionstamp: '0'.repeat(20) }) + '\n')
      .join('')
    writeFileSync(join(directory, family + '.jsonl'), body)
    return {
      family,
      disposition: 'authoritative',
      count: rows.length,
      bytes: Buffer.byteLength(body),
      sha256: createHash('sha256').update(body).digest('hex'),
    }
  })
  writeFileSync(
    join(directory, 'manifest.json'),
    JSON.stringify({
      version: 1,
      sourceId: 'synthetic',
      revision: 'fixture',
      consistency: 'frozen',
      capturedAt: '2026-01-01T00:00:00.000Z',
      families,
    }),
  )
}
