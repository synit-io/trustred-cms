// @vitest-environment node
import { readyCourses } from '../helpers/readyCourses'
import { sql } from '@payloadcms/db-sqlite'
import { getPayload, type Payload } from 'payload'
import { beforeAll, beforeEach, expect, it } from 'vitest'

import { getPublicCourse, listPublicCourses } from '@/lib/trustred/courses/public'
import config from '@/payload.config'

let payload: Payload
beforeAll(async () => {
  payload = await getPayload({ config: await config })
  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
  const db = payload.db.drizzle
  await db.run(sql`INSERT INTO courses(id,title,slug,description,location,starts_at,ends_at,capacity,status,waiting_list_enabled)
    VALUES (1,'A','one','Test','Test','2099-01-02T10:00:00Z','2099-01-02T14:00:00Z',1,'active',0),
      (2,'B','two','Test','Test','2099-01-01T10:00:00Z','2099-01-01T14:00:00Z',1,'active',1),
      (3,'C','past','Test','Test','2001-01-01T10:00:00Z','2001-01-01T14:00:00Z',1,'active',0),
      (4,'D','hidden','Test','Test','2099-01-01T10:00:00Z','2099-01-01T14:00:00Z',1,'archived',0),
      (5,'E','draft','Test','Test','2099-01-01T10:00:00Z','2099-01-01T14:00:00Z',1,'draft',0),
      (6,'F','open','Test','Test','2099-01-02T10:00:00Z','2099-01-02T14:00:00Z',1,'active',0)`)
  await db.run(sql`INSERT INTO course_reservations(id,course_id,fingerprint)
    VALUES (1,1,'test1'), (2,2,'test2'), (3,6,'test3')`)
  await db.run(sql`INSERT INTO course_registrations(id,course_id,reservation_id,first_name,last_name,street,house_number,postal_code,city,email,submitted_at,double_opt_in_requested_at,status,internal_notes)
    SELECT id,course_id,id,'Anna','Müller','Test','1','12345','Test',id||'@example.test',
    '2026-03-28T23:00:00.000Z','2026-03-28T23:00:00.000Z',
    CASE WHEN id=3 THEN 'pending_review' ELSE 'approved' END,'Private' FROM course_reservations`)
})

beforeEach(async () => {
  await readyCourses(payload)
  await payload.db.drizzle.run(sql`UPDATE course_settings SET mode='open'`)
})

it('lists upcoming active courses in stable date order and preserves explicit selections', async () => {
  const page = await listPublicCourses(payload, { limit: 2 })
  expect(page?.docs.map((c) => c.id)).toEqual([2, 1])
  expect(page?.totalPages).toBe(2)
  expect((await listPublicCourses(payload, { limit: 2, page: 2 }))?.docs.map((c) => c.id)).toEqual([
    6,
  ])
  const selection = await listPublicCourses(payload, { ids: [4, 3, 5, 6, 6, 1, 2], limit: 2 })
  expect(selection?.docs.map((c) => c.id)).toEqual([6, 1])
  expect((await listPublicCourses(payload, { ids: [] }))?.docs).toEqual([])
  expect(await getPublicCourse(payload, 'hidden')).toBeNull()
  expect(await getPublicCourse(payload, 'draft')).toBeNull()
  expect(await getPublicCourse(payload, 'past')).toMatchObject({
    canRegister: false,
    statusLabel: 'Kurs hat bereits begonnen',
  })
})

it('counts approved seats without exposing private data and distinguishes full and waitlisted courses', async () => {
  const result = await listPublicCourses(payload)
  expect(result?.docs).toMatchObject([
    { remaining: 0, canRegister: true, statusLabel: 'Warteliste' },
    { remaining: 0, canRegister: false, statusLabel: 'Ausgebucht' },
    { remaining: 1, canRegister: true, statusLabel: 'Anmeldung möglich', fee: 'Kostenlos' },
  ])
  expect(JSON.stringify(result)).not.toMatch(/Private|example.test|revision|legacy|fingerprint/)
})

it('keeps paused details visible and removes disabled courses from all projections', async () => {
  await payload.db.drizzle.run(sql`UPDATE course_settings SET mode='paused'`)
  expect(await getPublicCourse(payload, 'open')).toMatchObject({
    canRegister: false,
    statusLabel: 'Anmeldung pausiert',
  })
  await payload.db.drizzle.run(sql`UPDATE course_settings SET mode='disabled'`)
  expect(await getPublicCourse(payload, 'open')).toBeNull()
  expect(await listPublicCourses(payload, { ids: [1, 2] })).toBeNull()
})

it('shows prices and enforces intake dates and payment availability on direct links', async () => {
  const db = payload.db.drizzle
  await db.run(sql`INSERT INTO courses(id,title,slug,description,location,starts_at,ends_at,capacity,status,registration_opens_at,registration_closes_at,pricing_type,fee_amount_cents,fee_currency)
    VALUES (7,'G','later','Test','Test','2099-01-02T10:00:00Z','2099-01-02T14:00:00Z',1,'active','2098-01-01T10:00:00Z',NULL,'free',NULL,NULL),
      (8,'H','closed','Test','Test','2099-01-01T10:00:00Z','2099-01-01T14:00:00Z',1,'active',NULL,'2001-01-01T10:00:00Z','free',NULL,NULL),
      (9,'I','paid','Test','Test','2099-01-01T10:00:00Z','2099-01-01T14:00:00Z',1,'active',NULL,NULL,'paid',1200,'EUR')`)
  expect(await getPublicCourse(payload, 'later')).toMatchObject({
    canRegister: false,
    statusLabel: 'Anmeldung noch nicht geöffnet',
  })
  expect(await getPublicCourse(payload, 'closed')).toMatchObject({
    canRegister: false,
    statusLabel: 'Anmeldefrist abgelaufen',
  })
  expect(await getPublicCourse(payload, 'paid')).toMatchObject({
    canRegister: false,
    statusLabel: 'Zahlung derzeit nicht verfügbar',
    fee: '12,00 EUR',
    price: null,
  })
})
