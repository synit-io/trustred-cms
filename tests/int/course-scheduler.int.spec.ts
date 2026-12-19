// @vitest-environment node
import { sql } from '@payloadcms/db-sqlite'
import { getPayload, type Payload } from 'payload'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

import {
  enqueueCourseReminders,
  processCourseNotifications,
} from '@/lib/trustred/courses/broadcasts'
import { drainOutbox } from '@/lib/trustred/courses/outbox'
import { runCourseCycle } from '@/lib/trustred/courses/scheduler'
import config from '@/payload.config'

vi.mock('@/lib/trustred/courses/outbox', () => ({ drainOutbox: vi.fn() }))
vi.mock('@/lib/trustred/courses/broadcasts', () => ({
  processCourseNotifications: vi.fn(),
  enqueueCourseReminders: vi.fn(),
}))

let payload: Payload
const settings = () => payload.findGlobal({ slug: 'course-settings' })
const now = new Date('2027-03-28T07:13:00Z')

beforeAll(async () => {
  payload = await getPayload({ config: await config })
})

afterEach(() => {
  vi.unstubAllEnvs()
})

beforeEach(async () => {
  vi.stubEnv('TRUSTRED_COURSE_FAILURE_RETENTION', undefined)
  vi.resetAllMocks()
  vi.mocked(enqueueCourseReminders).mockResolvedValue({ queued: 0, done: true })
  await payload.updateGlobal({
    slug: 'course-settings',
    data: {
      mode: 'paused',
      workerHeartbeatAt: null,
      workerRuns: null,
      workerRetentionAt: null,
      workerRemindersAt: null,
      workerDrainAt: null,
      workerNotificationsAt: null,
    },
  })
})

it('leaves disabled installations alone and stops claiming work after shutdown', async () => {
  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'disabled' } })
  await runCourseCycle(payload, now)
  expect((await settings()).workerHeartbeatAt).toBeFalsy()
  expect(enqueueCourseReminders).not.toHaveBeenCalled()
  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
  let stopping = false
  vi.mocked(enqueueCourseReminders).mockImplementationOnce(async () => {
    stopping = true
    return { queued: 0, done: true }
  })
  await runCourseCycle(payload, now, () => stopping)
  expect(processCourseNotifications).not.toHaveBeenCalled()
  expect(drainOutbox).not.toHaveBeenCalled()
  expect((await settings()).workerRemindersAt).toBeFalsy()
})

it('resumes missed daily slots across the clock change and never moves checkpoints backwards', async () => {
  await runCourseCycle(payload, new Date('2027-03-27T06:59:00Z'))
  expect(enqueueCourseReminders).not.toHaveBeenCalled()
  await runCourseCycle(payload, new Date('2027-03-27T07:00:00Z'))
  expect(enqueueCourseReminders).toHaveBeenCalledTimes(1)
  vi.mocked(enqueueCourseReminders).mockResolvedValueOnce({ done: false, queued: 100 })
  await runCourseCycle(payload, now)
  expect((await settings()).workerRemindersAt).toBe('2027-03-27T07:00:00.000Z')
  const later = new Date('2027-03-29T12:00:00Z')
  await runCourseCycle(payload, later)
  expect((await settings()).workerRemindersAt).toBe('2027-03-28T07:00:00.000Z')
  await runCourseCycle(payload, later)
  await runCourseCycle(payload, now)
  expect(enqueueCourseReminders).toHaveBeenCalledTimes(4)
  expect(await settings()).toMatchObject({
    workerHeartbeatAt: later.toISOString(),
    workerDrainAt: later.toISOString(),
    workerNotificationsAt: later.toISOString(),
    workerRemindersAt: '2027-03-29T07:00:00.000Z',
    workerRetentionAt: null,
  })
})

it('drains independently of failed tasks and retries incomplete work on restart', async () => {
  vi.mocked(processCourseNotifications).mockRejectedValueOnce(new Error('private'))
  vi.mocked(enqueueCourseReminders).mockRejectedValueOnce(new Error('private'))
  const errors = vi.spyOn(payload.logger, 'error').mockImplementation(() => {})
  try {
    expect(await runCourseCycle(payload, now)).toBe(false)
    expect(drainOutbox).toHaveBeenCalledWith(payload, 200, expect.any(Function))
    expect(JSON.stringify(errors.mock.calls)).not.toContain('private')
    expect((await settings()).workerNotificationsAt).toBeFalsy()
    expect((await settings()).workerRemindersAt).toBeFalsy()
    expect(await runCourseCycle(payload, now)).toBe(true)
    expect((await settings()).workerNotificationsAt).toBe(now.toISOString())
    expect(enqueueCourseReminders).toHaveBeenCalledTimes(2)
  } finally {
    errors.mockRestore()
  }
})

it('retires old terminal bodies in bounded batches without clearing leased, pending, recent or undated work', async () => {
  const db = payload.db.drizzle
  await db.run(sql`INSERT INTO courses (title, slug, description, location, starts_at, ends_at, capacity)
    VALUES ('Training','training','Test','Berlin','2099-01-01','2099-01-02',10)`)
  await db.run(sql`INSERT INTO course_reservations (course_id,fingerprint) VALUES(1,'sample')`)
  await db.run(sql`INSERT INTO course_registrations (course_id,reservation_id,first_name,last_name,street,house_number,postal_code,city,email,submitted_at,double_opt_in_requested_at)
    VALUES(1,1,'Test','Person','Weg','1','10115','Berlin','test@example.test','2026-01-01','2026-01-01')`)
  await db.run(sql`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<105)
    INSERT INTO course_email_outbox (registration_id,event_key,template_key,text,status,failed_at,lease_owner)
    SELECT 1, 'sample-'||i,'approved','body',CASE WHEN i=102 THEN 'queued' ELSE 'failed' END,
      CASE WHEN i=103 THEN NULL WHEN i=104 THEN '2027-03-28' ELSE '2027-01-01' END,
      CASE WHEN i=105 THEN 'worker' ELSE NULL END FROM n`)
  const remaining = () =>
    db.all(sql`SELECT id FROM course_email_outbox WHERE text IS NOT NULL ORDER BY id`)
  await runCourseCycle(payload, now)
  expect(await remaining()).toHaveLength(105)
  vi.stubEnv('TRUSTRED_COURSE_FAILURE_RETENTION', 'true')
  await runCourseCycle(payload, now)
  expect(await remaining()).toHaveLength(5)
  expect((await settings()).workerRetentionAt).toBeFalsy()
  await runCourseCycle(payload, now)
  expect(await remaining()).toEqual([{ id: 102 }, { id: 103 }, { id: 104 }, { id: 105 }])
  expect((await settings()).workerRetentionAt).toBe('2027-03-28T03:00:00.000Z')
  expect(await db.all(sql`SELECT event_key FROM course_email_outbox`)).toHaveLength(105)
})

it('tracks failures separately from a fresh heartbeat, suppresses repeated alerts and records recovery', async () => {
  const logs = vi.spyOn(payload.logger, 'error').mockImplementation(() => {})
  vi.mocked(processCourseNotifications)
    .mockRejectedValueOnce(new Error('private'))
    .mockRejectedValueOnce(new Error('private'))
  try {
    expect(await runCourseCycle(payload, now)).toBe(false)
    expect(await runCourseCycle(payload, new Date(+now + 300000))).toBe(false)
    expect(logs).toHaveBeenCalledTimes(1)
    expect((await settings()).workerRuns).toMatchObject({
      notifications: { state: 'failed' },
      heartbeat: { state: 'complete' },
    })
    expect(await runCourseCycle(payload, new Date(+now + 600000))).toBe(true)
    expect((await settings()).workerRuns).toMatchObject({
      notifications: { state: 'complete', failedAt: new Date(+now + 300000).toISOString() },
    })
  } finally {
    logs.mockRestore()
  }
})
