// @vitest-environment node
import { sql } from '@payloadcms/db-sqlite'
import { createLocalReq, getPayload, type PayloadRequest } from 'payload'
import { beforeAll, expect, it, vi } from 'vitest'

import { registrationExport } from '@/lib/trustred/courses/registration-export'
import { courseRevenue } from '@/lib/trustred/courses/revenue'
import config from '@/payload.config'

// Courses/tests/fixtures/courses_migration.json
const header =
  'id,course,first_name,last_name,email,phone,status,waiting_list_position,submitted_at,reviewed_at,reviewed_by,payment_status,payment_provider,payment_amount_cents,payment_currency,payment_paid_at,course_total_revenue_cents,course_total_revenue_currency,course_revenue_by_currency,payment_environment,revenue_environment,exported_at'
let req: PayloadRequest
let viewer: PayloadRequest
const report = (filters = '') => registrationExport(req, new URLSearchParams(filters))
const submitted = '2025-01-01T23:30:00.000Z'
const paid = '2025-01-02T09:00:00.000Z'

beforeAll(async () => {
  vi.stubEnv('SITE_TIMEZONE', 'Europe/Berlin')
  const payload = await getPayload({ config: await config })
  const user = await payload.create({
    collection: 'users',
    context: { trustedUserProvisioning: true },
    data: {
      displayName: 'Review',
      email: 'review@example.test',
      password: crypto.randomUUID(),
      roles: ['course-approver'],
    },
  })
  req = await createLocalReq({ user }, payload)
  viewer = await createLocalReq({ user: { ...user, roles: ['course-viewer'] } }, payload)
  await expect(report()).rejects.toMatchObject({ status: 403 })
  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
  const db = payload.db.drizzle
  await db.run(sql`INSERT INTO courses (id,title,slug,description,location,starts_at,ends_at,capacity)
    SELECT value, 'Course ' || value, 'course-' || value, 'Test','Test',${submitted},${paid},10 FROM json_each('[1,2,3,4,5]')`)
  await db.run(sql`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<107)
    INSERT INTO course_reservations (id,course_id,fingerprint)
    SELECT i, CASE WHEN i<=4 THEN i WHEN i=5 THEN 2 WHEN i=6 THEN 3 ELSE 5 END, 'fp'||i FROM n`)
  await db.run(sql`INSERT INTO course_registrations (id,course_id,reservation_id,first_name,last_name,email,street,house_number,postal_code,city,submitted_at,double_opt_in_requested_at,status,internal_notes)
    SELECT id,course_id,id,'Test','Participant','user@example.test','A','1','00000','B',${submitted},${submitted},CASE WHEN id IN (5,6) THEN 'cancelled' ELSE 'approved' END,'PRIVATE' FROM course_reservations`)
  await db.run(sql`UPDATE course_registrations SET payment_status='paid', payment_amount_cents=3500,
    payment_provider='paypal',payment_paid_at=${paid},payment_currency=CASE WHEN id=6 THEN 'USD' WHEN id<>4 THEN ' eur ' END WHERE id BETWEEN 2 AND 6`)
  await db.run(sql`UPDATE course_registrations SET source_id='source',legacy_id='legacy',legacy_reviewer_id='deleted-reviewer',
    first_name=${'  =SUM(1,2)'}, last_name=${'@Name"\nMore'}, phone='+49123', reviewed_at=${paid} WHERE id=2`)
})

it('rejects unauthorized reads and invalid filters before streaming', async () => {
  await expect(registrationExport(viewer, new URLSearchParams())).rejects.toMatchObject({
    status: 403,
  })
  await expect(courseRevenue(viewer)).rejects.toMatchObject({ status: 403 })
  await expect(report('courseId=1&courseId=2')).rejects.toMatchObject({ status: 400 })
  await expect(report('status=unknown')).rejects.toMatchObject({ status: 400 })
})

it('matches the versioned export with local dates, escaped cells and whole-course paid totals', async () => {
  const csv = await report('q=sum&courseId=2&status=approved&dateFrom=2025-01-02&dateTo=2025-01-02')
  expect(csv.headers.get('cache-control')).toContain('no-store')
  expect(csv.headers.get('content-type')).toContain('text/csv')
  expect(await csv.text()).toContain(
    `${header}\nlegacy,Course 2,"'  =SUM(1,2)","'@Name""\nMore",user@example.test,'+49123,approved,,${submitted},${paid},deleted-reviewer,paid,paypal,3500, eur ,${paid},3500,EUR,"{""EUR"":3500}",historical-UNKNOWN,historical-UNKNOWN,`,
  )
  expect(await (await report('dateTo=2025-01-01')).text()).toBe(header)
  expect(await courseRevenue(req, [2])).toEqual(new Map())
  expect(await courseRevenue(req, [2], 'historical-UNKNOWN')).toEqual(
    new Map([
      [
        2,
        [
          {
            environment: 'historical-UNKNOWN',
            currency: 'EUR',
            totalRevenueCents: 3500,
            paidRegistrationCount: 1,
          },
        ],
      ],
    ]),
  )
})

it('distinguishes no revenue, mixed currencies and unknown historic currencies', async () => {
  const suffix = async (id: number) => (await report('status=approved&courseId=' + id)).text()
  expect(await suffix(1)).toContain(',0,,{}')
  expect(await suffix(3)).toContain(',,,"{""EUR"":3500,""USD"":3500}"')
  expect(await suffix(4)).toContain(',,,"{""UNKNOWN"":3500}"')
})

it('streams multiple batches in descending ID order for tied dates', async () => {
  const response = await report('courseId=5&page=2')
  const rows = (await response.text()).split('\n')
  expect(rows.shift()).toBe(header)
  expect(rows.map((row) => Number(row.split(',')[0]))).toEqual(
    Array.from({ length: 101 }, (_, index) => 107 - index),
  )
})

it('reports the current reviewer after CMS staff review a legacy registration', async () => {
  const id = req.user!.id
  await req.payload.db.drizzle.run(
    sql`UPDATE course_registrations SET reviewed_by_id=${id},legacy_reviewer_id='previous' WHERE id=1`,
  )
  expect(await (await report('courseId=1')).text()).toContain(',cms:' + id + ',')
})

it('keeps one consistent read snapshot across updates, deletions and new payments', async () => {
  const db = req.payload.db.drizzle
  const csv = await report('courseId=5')
  const reader = csv.body!.getReader()
  const decoder = new TextDecoder()
  await reader.read()
  const initial = decoder.decode((await reader.read()).value)
  await db.run(
    sql`UPDATE course_registrations SET first_name='Changed', payment_status='paid',payment_currency='USD',payment_amount_cents=777 WHERE id=7`,
  )
  await db.run(sql`DELETE FROM course_registrations WHERE id=8`)
  const final = decoder.decode((await reader.read()).value)
  expect(final).toContain('7,Course 5,Test')
  expect(final).not.toContain('Changed')
  expect(
    (initial + final)
      .split('\n')
      .slice(1)
      .map((row) => Number(row.split(',')[0])),
  ).toEqual(Array.from({ length: 101 }, (_, index) => 107 - index))
  expect(final).toContain(',0,,{},,UNKNOWN,')
  expect(await (await report('courseId=5')).text()).toContain('Changed')
})

it('keeps live course totals separate from sandbox in the same currency', async () => {
  const db = req.payload.db.drizzle
  for (const [id, environment, amount] of [
    [9, 'live', 900],
    [10, 'sandbox', 1000],
  ] as const) {
    await db.run(
      sql`UPDATE course_registrations SET payment_status='paid',payment_currency='EUR',payment_amount_cents=${amount} WHERE id=${id}`,
    )
    await req.payload.create({
      collection: 'course-payments',
      data: {
        course: 5,
        registration: id,
        reservation: id,
        registrationInput: {},
        provider: 'paypal',
        paymentEnvironment: environment,
        requestId: environment,
        reservedRegistrationId: environment,
        expectedAmountCents: amount,
        expectedCurrency: 'EUR',
        status: 'finalized',
        revision: 1,
      },
    })
  }
  expect((await courseRevenue(req, [5])).get(5)).toEqual([
    { environment: 'live', currency: 'EUR', totalRevenueCents: 900, paidRegistrationCount: 1 },
  ])
  expect((await courseRevenue(req, [5], 'sandbox')).get(5)).toMatchObject([
    { currency: 'EUR', totalRevenueCents: 1000 },
  ])
  const csv = await (await report('courseId=5')).text()
  expect(csv).toContain('900,EUR,"{""EUR"":900}",live,live,')
  expect(csv).toContain('1000,EUR,"{""EUR"":1000}",sandbox,sandbox,')
})
