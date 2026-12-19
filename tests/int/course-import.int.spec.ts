// @vitest-environment node
import { execFile } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync, backup } from 'node:sqlite'
import { promisify } from 'node:util'
import { expect, it, vi } from 'vitest'
import { createLocalReq, getPayload } from 'payload'
import { confirmRegistration, resendConfirmation } from '@/lib/trustred/courses/registration'
import { getPublicCourse } from '@/lib/trustred/courses/public'
import { returnPayment } from '@/lib/trustred/courses/payments'
import { digest, readExport } from '../../scripts/courses/export-reader'
import { importCourses, type Options } from '../../scripts/courses/import'
import { families } from '../../scripts/courses/mapping'
import { fixture } from '../fixtures/course-export'

function snapshot(dir: string) {
  const directory = join(dir, 'export')
  mkdirSync(directory)
  const data = fixture()
  const approved = data.registrations[0].value as Record<string, unknown>
  const paidAt = '2020-01-01T10:01:00.000Z'
  data.registrations[0].value = {
    ...approved,
    paymentProvider: 'paypal',
    paymentStatus: 'paid',
    paymentCaptureId: 'CAPTURE',
    paymentAmountCents: 1600,
    paymentCurrency: 'USD',
    paymentPaidAt: paidAt,
  }
  data.pending_paid_registrations.push({
    key: ['pending_paid_registrations', 'settled'],
    value: {
      ...(data.pending_paid_registrations[0].value as object),
      id: 'settled',
      registrationInput: approved,
      registrationId: 'reg',
      feeAmountCents: 1600,
      feeCurrency: 'USD',
      paypalOrderId: 'SETTLED',
      status: 'finalized',
      capturePaidAt: paidAt,
      capture: {
        orderId: 'SETTLED',
        customId: 'settled',
        captureId: 'CAPTURE',
        status: 'COMPLETED',
        amountCents: 1600,
        currency: 'USD',
      },
    },
  })
  // Deliberately reverse queue order relative to the source keys and tied timestamps.
  for (const [id, position] of [
    ['wait-a', 2],
    ['wait-b', 1],
  ] as const) {
    data.registrations.push({
      key: ['registrations', id],
      value: {
        ...approved,
        id,
        status: 'waitlisted',
        waitingListPosition: position,
        email: id.toUpperCase() + '@example.test',
        reviewedBy: 'retired',
      },
    })
  }
  data.users.push({
    key: ['users', 'retired'],
    value: {
      ...(data.users[0].value as Record<string, unknown>),
      id: 'retired',
      role: 'admin',
      active: false,
      email: 'retired@example.test',
      emailNormalized: 'retired@example.test',
    },
  })
  data.pending_paid_registration_fingerprints = [
    {
      key: [
        'pending_paid_registration_fingerprints',
        'course',
        digest(
          [
            'course',
            'paid@example.test',
            'test',
            'person',
            'testweg',
            '1',
            '10115',
            'berlin',
            '',
          ].join('\0'),
        ),
      ],
      value: 'pending',
    },
  ]
  const entries = Object.entries(families).flatMap(([disposition, names]) =>
    names.map((family) => {
      if (disposition !== 'authoritative')
        return { family, disposition, count: 1, bytes: 0, sha256: null }
      const lines = data[family]
        .map((entry) => JSON.stringify({ ...entry, versionstamp: '0'.repeat(20) }) + '\n')
        .join('')
      writeFileSync(join(directory, family + '.jsonl'), lines)
      return {
        family,
        disposition,
        count: data[family].length,
        bytes: Buffer.byteLength(lines),
        sha256: digest(lines),
      }
    }),
  )
  const manifest = {
    version: 1,
    sourceId: 'sample',
    revision: 'rev1',
    capturedAt: new Date().toISOString(),
    consistency: 'frozen',
    families: entries,
  }
  function write() {
    const body = JSON.stringify(manifest)
    writeFileSync(join(directory, 'manifest.json'), body)
    return digest(body)
  }
  return { directory, manifest, write }
}

it('validates version, consistency, source, file list, counts, checksums and omitted families', () => {
  const dir = mkdtempSync(join(tmpdir(), 'course-export-'))
  try {
    const { manifest, directory, write } = snapshot(dir)
    const check = () => readExport(directory, 'sample', write())
    expect(Object.keys(check().counts)).toHaveLength(Object.values(families).flat().length)
    for (const field of [
      { version: 2 },
      { consistency: 'provisional' },
      { sourceId: 'other' },
      { capturedAt: 'invalid' },
    ]) {
      const saved = { ...manifest }
      Object.assign(manifest, field)
      expect(check).toThrow()
      Object.assign(manifest, saved)
    }
    const first = manifest.families[0]
    for (const field of [
      { count: 99 },
      { family: 'unexpected' },
      { sha256: 'bad' },
      { disposition: 'derived' },
    ]) {
      const saved = { ...first }
      Object.assign(first, field)
      expect(check).toThrow()
      Object.assign(first, saved)
    }
    writeFileSync(join(directory, 'sessions.jsonl'), '')
    expect(check).toThrow()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('preflights, rolls back a failed batch, resumes, verifies and refuses drift or credential changes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'course-transfer-'))
  try {
    const { directory, write, manifest } = snapshot(dir)
    const database = join(dir, 'target.db')
    const staff = join(dir, 'staff.json')
    const options: Options = {
      directory,
      database,
      staff,
      source: 'sample',
      site: 'Synthetic',
      checksum: write(),
    }
    const run = (script: string, args: string[] = []) =>
      promisify(execFile)(
        process.execPath,
        ['--import=tsx/esm', 'scripts/' + script + '.ts', ...args],
        { env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: 'file:' + database } },
      )
    await run('run-migrations')
    const db = new DatabaseSync(database)
    try {
      db.exec(`INSERT INTO site_settings(site_name) VALUES('Synthetic');
      INSERT INTO users(display_name,email) VALUES('Existing','staff@example.test');
      INSERT INTO users_roles("order",parent_id,value) VALUES(1,1,'course-viewer');
      INSERT INTO course_settings(mode) VALUES('disabled');
      INSERT INTO faqs(question,answer) VALUES ('Existing','Keep');
      INSERT INTO media(alt, filename) VALUES ('Existing image','existing.jpg');
      INSERT INTO forms(title) VALUES ('Existing form');
      INSERT INTO form_submissions(form_id) VALUES (1);
      INSERT INTO form_submissions_submission_data(_order,_parent_id,id,field,value)
        VALUES (1,1,'row','answer','Keep');
      INSERT INTO courses(title, slug, description, location, starts_at, ends_at, capacity,featured_image_id)
        VALUES ('Other','kurs','Other','Here','2099-01-01','2099-01-02',2,1)`)
      const review = [
        { legacyId: 'staff', active: true, role: 'viewer', cmsId: 1 },
        { legacyId: 'retired', active: false, role: 'admin', cmsId: null },
      ]
      writeFileSync(staff, JSON.stringify([{ ...review[0], cmsId: 2 }, review[1]]))
      expect(() => importCourses(options, 'apply')).toThrow(/mismatched/)
      writeFileSync(staff, JSON.stringify([review[0], { ...review[1], cmsId: 1 }]))
      expect(() => importCourses(options, 'apply')).toThrow(/historical actors/)
      writeFileSync(staff, JSON.stringify(review))
      const args = Object.entries(options).flatMap(([key, value]) => ['--' + key, value])
      const existing = (connection: DatabaseSync) =>
        [
          'SELECT display_name,email FROM users',
          'SELECT parent_id,value FROM users_roles',
          'SELECT site_name FROM site_settings',
          'SELECT mode FROM course_settings',
          'SELECT question,answer FROM faqs',
          'SELECT title,filename,alt FROM courses JOIN media ON featured_image_id=media.id',
          'SELECT title,field,value FROM forms JOIN form_submissions s ON forms.id=s.form_id JOIN form_submissions_submission_data d ON d._parent_id=s.id',
        ].map((query) => connection.prepare(query).all())
      const baseline = existing(db)
      expect(baseline.every((rows) => rows.length === 1)).toBe(true)
      const before = join(dir, 'before.db')
      await backup(db, before)
      const dry = await run('import-courses', args)
      expect(JSON.parse(dry.stdout)).toMatchObject({
        operation: 'check',
        inserted: 0,
        staffMapped: 1,
        historicalStaff: 1,
      })
      expect(dry.stdout).not.toContain('@')
      expect(db.prepare('SELECT count(*) n FROM courses').get()?.n).toBe(1)
      expect(() => importCourses({ ...options, site: 'different' }, 'apply')).toThrow(/site/)
      expect(() => importCourses(options, 'verify')).toThrow(/completed/)
      db.exec("UPDATE course_settings SET mode='paused'")
      expect(() => importCourses(options, 'apply')).toThrow(/Disable/)
      db.exec(
        "UPDATE course_settings SET mode='disabled'; UPDATE users_roles SET value='super-admin'",
      )
      expect(() => importCourses(options, 'apply')).toThrow(/grants/)
      db.exec("UPDATE users_roles SET value='course-viewer'")
      db.exec(
        `CREATE TRIGGER interrupt BEFORE INSERT ON course_email_logs BEGIN SELECT RAISE(ABORT,'rollback'); END`,
      )
      expect(() => importCourses(options, 'apply')).toThrow()
      expect(db.prepare('SELECT count(*) n FROM course_registrations').get()?.n).toBe(0)
      expect(db.prepare('SELECT count(*) n FROM trustred_course_imports').get()?.n).toBe(0)
      db.exec('DROP TRIGGER interrupt')
      const start = performance.now()
      const imported = importCourses(options, 'apply')
      const duration = performance.now() - start
      expect(imported.inserted).toBeGreaterThan(0)
      expect(importCourses(options, 'apply').inserted).toBe(0)
      const verifyStart = performance.now()
      expect(importCourses(options, 'verify').verified).toEqual(imported.verified)
      const verifyMs = performance.now() - verifyStart
      expect(JSON.parse((await run('verify-courses', args)).stdout).verified).toEqual(
        imported.verified,
      )
      expect(
        db
          .prepare(
            "SELECT slug,registration_opens_at,registration_closes_at FROM courses WHERE legacy_id='course'",
          )
          .get(),
      ).toEqual({ slug: 'kurs-2', registration_opens_at: null, registration_closes_at: null })
      expect(
        db.prepare("SELECT reviewed_by_id FROM course_registrations WHERE legacy_id='reg'").get()
          ?.reviewed_by_id,
      ).toBe(1)
      expect(db.prepare('SELECT count(*) n FROM course_confirmations').get()?.n).toBe(0)
      expect(db.prepare('SELECT count(*) n FROM users_roles').get()?.n).toBe(1)
      expect(
        db.prepare('SELECT count(*) n FROM course_payments WHERE registration_id IS NULL').get()?.n,
      ).toBe(1)
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
      reconcileFixture(db)
      expect(existing(db)).toEqual(baseline)
      const message = db
        .prepare("SELECT html,text FROM course_email_outbox WHERE legacy_id='queued'")
        .get()
      expect(message?.text).toContain('http://localhost:3000/kurse/kurs-2')
      expect(message?.html).not.toContain('old.example.test')
      db.exec("UPDATE course_payments SET resolution='Edited'")
      expect(() => importCourses(options, 'verify')).toThrow(/fields/)
      db.exec('UPDATE course_payments SET resolution=NULL')
      const activation = join(dir, 'activation.db')
      await backup(db, activation)
      await rehearseActivation(activation)
      manifest.revision = 'changed'
      expect(() => importCourses({ ...options, checksum: write() }, 'apply')).toThrow(/snapshot/)
      manifest.revision = 'rev1'
      write()
      db.exec("UPDATE faqs SET answer='Changed'")
      expect(() => importCourses(options, 'verify')).toThrow(/baseline/)
      db.exec(
        "UPDATE faqs SET answer='Keep'; UPDATE course_registrations SET internal_notes='Edited'",
      )
      expect(() => importCourses(options, 'apply')).toThrow(/fields/)
      const restored = join(dir, 'restored.db')
      const original = new DatabaseSync(before, { readOnly: true })
      const restoreStart = performance.now()
      try {
        await backup(original, restored)
      } finally {
        original.close()
      }
      const restoredDB = new DatabaseSync(restored, { readOnly: true })
      try {
        expect(existing(restoredDB)).toEqual(baseline)
        expect(restoredDB.prepare('SELECT count(*) n FROM courses').get()?.n).toBe(1)
        expect(restoredDB.prepare('SELECT answer FROM faqs').get()?.answer).toBe('Keep')
        expect(restoredDB.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok')
      } finally {
        restoredDB.close()
      }
      console.info('Synthetic transfer ms', {
        apply: Math.ceil(duration),
        verify: Math.ceil(verifyMs),
        restore: Math.ceil(performance.now() - restoreStart),
      })
    } finally {
      db.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}, 60000)

// Use direct SQL and the synthetic source facts, independently of the importer's plan.
function reconcileFixture(db: DatabaseSync) {
  const submitted = '2020-01-01T10:00:00.000Z'
  expect(
    db
      .prepare(
        `SELECT c.legacy_id AS course, r.status, count(*) AS total,
    sum(r.consent_accepted) AS consent, count(r.double_opt_in_confirmed_at) AS confirmed
    FROM course_registrations r JOIN courses c ON c.id=r.course_id
    GROUP BY c.legacy_id,r.status ORDER BY r.status`,
      )
      .all(),
  ).toEqual([
    { course: 'course', status: 'approved', total: 1, consent: 1, confirmed: 1 },
    { course: 'course', status: 'submitted', total: 1, consent: 1, confirmed: 0 },
    { course: 'course', status: 'waitlisted', total: 2, consent: 2, confirmed: 2 },
  ])
  expect(
    db
      .prepare(
        `SELECT legacy_id, email, submitted_at, reviewed_by_id, legacy_reviewer_id
    FROM course_registrations WHERE status='waitlisted' ORDER BY waiting_list_position`,
      )
      .all(),
  ).toEqual(
    ['wait-b', 'wait-a'].map((id) => ({
      legacy_id: id,
      email: id + '@example.test',
      submitted_at: submitted,
      reviewed_by_id: null,
      legacy_reviewer_id: 'retired',
    })),
  )
  expect(
    db
      .prepare(
        `SELECT p.order_id,p.status,p.expected_amount_cents,p.expected_currency,
    p.capture_id, r.legacy_id, r.payment_amount_cents,r.payment_currency
    FROM course_payments p JOIN course_reservations s ON p.reservation_id=s.id
    LEFT JOIN course_registrations r ON r.id=p.registration_id AND r.reservation_id=s.id
      AND r.payment_capture_id=p.capture_id AND r.payment_amount_cents=p.captured_amount_cents
      AND r.payment_currency=p.captured_currency ORDER BY p.order_id`,
      )
      .all(),
  ).toEqual([
    {
      order_id: 'ORDER',
      status: 'checkout_created',
      expected_amount_cents: 1500,
      expected_currency: 'EUR',
      capture_id: null,
      legacy_id: null,
      payment_amount_cents: null,
      payment_currency: null,
    },
    {
      order_id: 'SETTLED',
      status: 'finalized',
      expected_amount_cents: 1600,
      expected_currency: 'USD',
      capture_id: 'CAPTURE',
      legacy_id: 'reg',
      payment_amount_cents: 1600,
      payment_currency: 'USD',
    },
  ])
  expect(
    db
      .prepare(
        `SELECT a.action,a.actor_id,a.occurred_at,l.delivery_status,l.sent_at,l.attempt
    FROM course_activity a JOIN course_registrations r ON a.entity_id=CAST(r.id AS TEXT)
    JOIN course_email_logs l ON l.registration_id=r.id WHERE r.legacy_id='reg'`,
      )
      .all(),
  ).toEqual([
    {
      action: 'registration.approve',
      actor_id: 1,
      occurred_at: submitted,
      delivery_status: 'sent',
      sent_at: submitted,
      attempt: 1,
    },
  ])
  expect(
    db
      .prepare(
        `SELECT status,count(*) AS total,sum(attempt) AS attempts,
    min(CASE WHEN status='queued' THEN next_attempt_at END) AS due
    FROM course_email_outbox GROUP BY status ORDER BY status`,
      )
      .all(),
  ).toEqual([
    { status: 'failed', total: 1, attempts: 1, due: null },
    { status: 'queued', total: 1, attempts: 1, due: submitted },
    { status: 'sent', total: 1, attempts: 0, due: null },
    { status: 'suppressed', total: 2, attempts: 1, due: null },
  ])
  expect(
    db
      .prepare(
        `SELECT r.legacy_id,n.recipient_count,n.cutoff_at,n.completed_at
    FROM course_notifications n JOIN course_registrations r ON r.id=json_extract(n.cursor,'$.id')
    JOIN course_email_outbox j ON j.event_key='course_change:'||n.id||':'||r.id
    WHERE n.legacy_id='notice'`,
      )
      .all(),
  ).toEqual([{ legacy_id: 'reg', recipient_count: 1, cutoff_at: submitted, completed_at: null }])
}

// Exercise the live CMS commands on a separate copy after the verification boundary.
async function rehearseActivation(database: string) {
  vi.stubEnv('DATABASE_URL', 'file:' + database)
  vi.stubEnv('PAYLOAD_MIGRATING', 'true')
  try {
    const cms = await getPayload({ config: (await import('@/payload.config')).default })
    try {
      await cms.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
      const course = await getPublicCourse(cms, 'kurs-2')
      expect(course?.remaining).toBe(7)
      expect(await returnPayment(cms, 'pending', 'ORDER')).toBeNull()
      await expect(
        confirmRegistration(await createLocalReq({}, cms), 'x'.repeat(43)),
      ).rejects.toMatchObject({ status: 400 })
      await resendConfirmation(await createLocalReq({}, cms), course!.id, 'pending@example.test')
      const { docs } = await cms.find({
        collection: 'course-email-outbox',
        where: {
          status: { equals: 'queued' },
          templateKey: { equals: 'double_opt_in_confirmation' },
        },
      })
      expect(docs).toHaveLength(1)
      const token = docs[0].text?.split('/kurse/bestaetigen#')[1]
      if (!token) throw new Error('Missing CMS confirmation')
      await confirmRegistration(await createLocalReq({}, cms), token)
      const result = await cms.find({
        collection: 'course-registrations',
        where: { legacyId: { equals: 'submitted' } },
      })
      expect(result.docs[0].status).toBe('pending_review')
    } finally {
      await cms.destroy()
    }
  } finally {
    vi.unstubAllEnvs()
  }
}
