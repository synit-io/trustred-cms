// @vitest-environment node
import { sql } from '@payloadcms/db-sqlite'
import { createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'
import { beforeAll, expect, it } from 'vitest'

import { listParticipants } from '@/lib/trustred/courses/participant-lists'
import config from '@/payload.config'

let payload: Payload
let req: PayloadRequest
const zone = 'Europe/Berlin'

beforeAll(async () => {
  payload = await getPayload({ config: await config })
  const user = await payload.create({
    collection: 'users',
    context: { trustedUserProvisioning: true },
    data: {
      displayName: 'Viewer',
      email: 'list-viewer@example.test',
      password: crypto.randomUUID(),
      roles: ['course-viewer'],
    },
  })
  req = await createLocalReq({ user }, payload)
  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
  const db = payload.db.drizzle
  await db.run(sql`INSERT INTO courses(id,title,slug,description,location,starts_at,ends_at,capacity,status)
    VALUES (1,'Übung 100%','test','Test','Test','2099-01-01T10:00:00Z','2099-01-01T14:00:00Z',1,'active'),
           (2,'École','second','Test','Test','2099-01-01T10:00:00Z','2099-01-01T14:00:00Z',1,'active')`)
  await db.run(sql`WITH RECURSIVE seq(id) AS (SELECT 1 UNION ALL SELECT id+1 FROM seq WHERE id < 504)
    INSERT INTO course_reservations(id,course_id,fingerprint)
    SELECT id, CASE WHEN id=504 THEN 2 ELSE 1 END, 'test'||id FROM seq`)
  await db.run(sql`INSERT INTO course_registrations(id,course_id,reservation_id,first_name,last_name,street,house_number,postal_code,city,email,submitted_at,double_opt_in_requested_at,status,waiting_list_position,internal_notes)
    SELECT id,course_id,id,'Anna','Müller','Test','1','12345','Test',id||'@example.test',
    CASE WHEN id=502 THEN '2026-03-29T22:00:00.000Z' WHEN id=503 THEN '2026-03-28T22:59:59.999Z' ELSE '2026-03-28T23:00:00.000Z' END,
    '2026-03-28T23:00:00.000Z',
    CASE WHEN id<=2 THEN 'waitlisted' WHEN id=3 THEN 'approved' WHEN id=4 THEN 'submitted' ELSE 'pending_review' END,
    CASE WHEN id<=2 THEN 3-id END,'Private' FROM course_reservations`)
})

it('counts all filtered rows while paging projections in stable descending submission order', async () => {
  const params = { q: ' übung 100% ', dateFrom: '2026-03-29', dateTo: '2026-03-29' }
  const first = await listParticipants(req, params, zone)
  expect(first.totals).toEqual({
    total: 501,
    pending: 497,
    approved: 1,
    submitted: 1,
    waitlisted: 2,
  })
  expect(first.docs).toHaveLength(50)
  expect(first.docs[0].id).toBe(501)
  expect(first.docs[0]).not.toHaveProperty('internalNotes')
  expect(first.docs[0]).not.toHaveProperty('street')
  expect(first.totalPages).toBe(11)
  const next = await listParticipants(req, { ...params, page: '2' }, zone)
  expect(next.docs[0].id).toBe(451)
  const last = await listParticipants(req, { ...params, page: '12' }, zone)
  expect(last.docs.map((row) => row.id)).toEqual([1])
})

it('scopes by course, status, full name, email and position on the waiting list', async () => {
  const results = await listParticipants(
    req,
    { courseId: '2', q: 'Anna MÜLLER 504@', status: 'pending_review' },
    zone,
  )
  expect(results.docs.map((row) => row.id)).toEqual([504])
  expect((await listParticipants(req, { q: '_' }, zone)).totals.total).toBe(0)
  expect((await listParticipants(req, { q: 'école' }, zone)).totals.total).toBe(1)
  expect((await listParticipants(req, { q: '*?[' }, zone)).totals.total).toBe(0)
  const waiting = await listParticipants(req, { status: 'approved', courseId: '1' }, zone, true)
  expect(waiting.docs.map((row) => row.id)).toEqual([2, 1])
})

it('denies anonymous reads and invalid filter values', async () => {
  await expect(listParticipants(await createLocalReq({}, payload), {}, zone)).rejects.toMatchObject(
    { status: 403 },
  )
  for (const params of [
    { dateTo: 'bad' },
    { courseId: '1 UNION' },
    { status: 'constructor' },
    { status: ['all', 'approved'] },
  ]) {
    await expect(listParticipants(req, params, zone)).rejects.toMatchObject({ status: 400 })
  }
})
