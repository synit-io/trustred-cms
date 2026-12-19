// @vitest-environment node
import { sql } from '@payloadcms/db-sqlite'
import { createLocalReq, getPayload } from 'payload'
import { afterEach, expect, it, vi } from 'vitest'

import { courseOperations } from '@/lib/trustred/courses/operations'
import { intakeReadiness } from '@/lib/trustred/courses/readiness'
import { runCourseCycle } from '@/lib/trustred/courses/scheduler'
import { recoverPayments } from '@/lib/trustred/courses/payments'
import { readyCourses } from '../helpers/readyCourses'
import config from '@/payload.config'

vi.mock('@/lib/trustred/courses/payments', () => ({ recoverPayments: vi.fn() }))

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('keeps the five-minute payment and daily reminder schedule under slow, rejecting and recovered mail', async () => {
  const payload = await getPayload({ config: await config })
  const user = await payload.create({
    collection: 'users',
    context: { trustedUserProvisioning: true },
    data: {
      displayName: 'Test',
      roles: ['course-approver'],
      email: 'review@example.test',
      password: crypto.randomUUID(),
    },
  })
  const req = await createLocalReq({ user }, payload)
  const db = payload.db.drizzle
  const start = Date.parse('2027-01-02T06:55:00Z')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(start)
  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
  await readyCourses(payload)
  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'open' } })
  await db.run(sql`INSERT INTO courses (title, slug, description, location, starts_at, ends_at, capacity,status)
    VALUES ('Training','training','Test','Berlin','2099-01-01','2099-01-02',10,'active')`)
  await db.run(sql`INSERT INTO course_reservations (course_id,fingerprint) VALUES(1,'sample')`)
  await db.run(sql`INSERT INTO course_registrations (course_id,reservation_id,first_name,last_name,street,house_number,postal_code,city,email,submitted_at,double_opt_in_requested_at,status)
    VALUES(1,1,'Test','Person','Weg','1','10115','Berlin','test@example.test','2026-01-01','2026-01-01','approved')`)
  await db.run(sql`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<36)
    INSERT INTO course_email_outbox (registration_id,event_key,template_key,recipient_email,subject,text,status,created_at)
    SELECT 1, 'sample-'||i,'approved','test@example.test','Test','body','queued','2027-01-02T06:55:00.000Z' FROM n`)
  let latency = 30000
  let rejecting = false
  let active = 0,
    peak = 0
  const smtp = vi.spyOn(payload, 'sendEmail').mockImplementation(async () => {
    const finish = Date.now() + latency
    peak = Math.max(peak, ++active)
    // Concurrent sends finish at the same simulated instant.
    await Promise.resolve()
    vi.setSystemTime(Math.max(finish, Date.now()))
    active--
    return rejecting ? { rejected: ['test@example.test'] } : { accepted: ['test@example.test'] }
  })
  async function cycle(index: number) {
    const at = start + index * 300000
    vi.setSystemTime(at)
    const success = await runCourseCycle(payload)
    const report = await courseOperations(req)
    expect(report.runs.workerHeartbeatAt).toBe(new Date(at).toISOString())
    expect(report.counts.leased).toBe(0)
    return { success, report, duration: Date.now() - at }
  }
  for (let i = 0; i < 3; i++) {
    const { success, report, duration } = await cycle(i)
    expect(success).toBe(true)
    expect(duration).toBe(90000)
    expect(report.counts.queued).toBe(36 - (i + 1) * 6)
    expect(report.oldestMinutes).toBe(1 + i * 5)
    expect(report.staleTasks).toEqual([])
    if (i > 0) expect(report.runs.workerRemindersAt).toBe('2027-01-02T07:00:00.000Z')
  }
  expect(peak).toBe(2)
  expect((await intakeReadiness(payload)).issues.join(' ')).toContain('Versandrückstand')
  rejecting = true
  latency = 1000
  const failed = await cycle(3)
  expect(failed.report.counts.queued).toBe(18)
  expect(failed.duration).toBe(9000)
  expect((await intakeReadiness(payload)).issues.join(' ')).toContain('Versandrückstand')
  rejecting = false
  latency = 100
  const recovered = await cycle(4)
  expect(recovered.duration).toBe(900)
  expect(recovered.report.counts.queued).toBe(0)
  expect((await intakeReadiness(payload)).issues).toEqual([])
  expect(smtp).toHaveBeenCalledTimes(54)
  expect(vi.mocked(recoverPayments).mock.calls.map((call) => Number(call[1]))).toEqual(
    [0, 1, 2, 3, 4].map((i) => start + i * 300000),
  )
  vi.spyOn(payload.logger, 'error').mockImplementation(() => {})
  vi.mocked(recoverPayments).mockRejectedValue(new Error('unavailable'))
  for (const index of [5, 6, 7]) {
    const { success, report } = await cycle(index)
    expect(success).toBe(false)
    expect(report.staleTasks).toEqual(index === 7 ? ['payments'] : [])
  }
  expect((await intakeReadiness(payload)).issues.join(' ')).toContain('Zahlungsabgleich')
  vi.mocked(recoverPayments).mockResolvedValue(0)
  expect((await cycle(8)).report.staleTasks).toEqual([])
  expect((await intakeReadiness(payload)).issues).toEqual([])
  vi.setSystemTime(start + 51 * 60000)
  expect((await courseOperations(req)).staleTasks).toEqual([
    'heartbeat',
    'payments',
    'notifications',
    'drain',
  ])
  expect((await intakeReadiness(payload)).issues).toHaveLength(4)
  expect((await cycle(11)).report.staleTasks).toEqual([])
  expect((await intakeReadiness(payload)).issues).toEqual([])
})
