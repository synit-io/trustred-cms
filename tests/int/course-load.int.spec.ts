// @vitest-environment node
import { readyCourses, version } from '../helpers/readyCourses'
import { sql } from '@payloadcms/db-sqlite'
import { createLocalReq, getPayload } from 'payload'
import { it, expect, vi } from 'vitest'

import { startCheckout } from '@/lib/trustred/courses/checkout'
import { reviewRegistration } from '@/lib/trustred/courses/decisions'
import { submitRegistration } from '@/lib/trustred/courses/registration'
import { runCourseCycle } from '@/lib/trustred/courses/scheduler'
import config from '@/payload.config'

// Repeatable local concurrency sample, not a deployment capacity threshold.
it('keeps one last seat during a mixed burst and drains remaining work on restart', async () => {
  const pairs = Number(process.env.TRUSTRED_COURSE_LOAD_PAIRS ?? 8)
  // Stay within a single 200-message drain, including the two review fixtures.
  if (!Number.isSafeInteger(pairs) || pairs < 1 || pairs > 100)
    throw new Error('Expected 1 to 100 free and paid registration pairs')
  const cms = await getPayload({ config: await config })
  const user = await cms.create({
    collection: 'users',
    context: { trustedUserProvisioning: true },
    data: {
      displayName: 'Test',
      email: 'review@example.test',
      password: crypto.randomUUID(),
      roles: ['course-admin'],
    },
  })
  await cms.updateGlobal({
    slug: 'course-settings',
    data: { mode: 'paused', paymentsEnabled: true },
  })
  await readyCourses(cms)
  await cms.db.drizzle.run(sql`UPDATE course_settings SET mode='open'`)
  const course = (pricingType: 'free' | 'paid') =>
    cms.create({
      collection: 'courses',
      data: {
        title: pricingType,
        slug: pricingType,
        description: 'Test',
        location: 'Berlin',
        startsAt: '2099-01-01T10:00:00Z',
        endsAt: '2099-01-01T11:00:00Z',
        capacity: 1,
        waitingListEnabled: true,
        revision: 1,
        pricingType,
        status: 'active',
        ...(pricingType === 'paid' ? { feeAmountCents: 1200, feeCurrency: 'EUR' } : {}),
      },
    })
  const free = await course('free')
  const paid = await course('paid')
  const fields = (i: number) => ({
    firstName: 'Test',
    lastName: 'Test',
    street: 'Test',
    city: 'Berlin',
    houseNumber: '1',
    postalCode: '10115',
    email: 'test' + i + '@example.test',
    disclosureVersion: version,
    consentAccepted: true,
  })
  const register = async (i: number) =>
    submitRegistration(await createLocalReq({}, cms), free.id, fields(i))
  await register(0)
  await register(1)
  const { docs: rows } = await cms.find({ collection: 'course-registrations', depth: 0 })
  const createOrder = vi.fn(async () => {
    const orderId = crypto.randomUUID()
    return { orderId, approvalUrl: 'https://www.sandbox.paypal.com/checkoutnow?token=' + orderId }
  })
  const network = vi.fn(() => {
    throw new Error('External call disabled')
  })
  vi.stubGlobal('fetch', network)
  const begin = vi.spyOn(cms.db, 'beginTransaction')
  vi.spyOn(cms, 'sendEmail').mockResolvedValue({ accepted: ['sink@example.test'] })
  const latency: number[] = []
  const timed = async (work: () => Promise<unknown>) => {
    const start = performance.now()
    try {
      return await work()
    } finally {
      latency.push(Math.round(performance.now() - start))
    }
  }
  try {
    const approvals = rows.map((row) =>
      timed(async () =>
        reviewRegistration(await createLocalReq({ user }, cms), {
          id: row.id,
          courseId: free.id,
          status: row.status,
          updatedAt: row.updatedAt,
          action: 'approve',
          internalNotes: '',
          adminMessage: '',
        }),
      ),
    )
    const burst = Array.from({ length: pairs }, (_, i) => [
      timed(() => register(i + 2)),
      timed(async () =>
        startCheckout(
          await createLocalReq({}, cms),
          paid.id,
          fields(i + 2),
          { amountCents: 1200, currency: 'EUR' },
          { createOrder },
        ),
      ),
    ]).flat()
    const results = await Promise.allSettled([
      ...approvals,
      ...burst,
      timed(() => runCourseCycle(cms)),
    ])
    expect(results.slice(0, 2).filter((r) => r.status === 'rejected')).toMatchObject([
      { reason: { status: 409 } },
    ])
    const errors = results.slice(2).filter((r) => r.status === 'rejected')
    expect(errors).toHaveLength(0)
    expect(results.at(-1)).toMatchObject({ value: true })
    expect(createOrder).toHaveBeenCalledTimes(pairs)
    expect(
      (
        await cms.count({
          collection: 'course-payments',
          where: { status: { equals: 'checkout_created' } },
        })
      ).totalDocs,
    ).toBe(pairs)
    expect((await cms.count({ collection: 'course-registrations' })).totalDocs).toBe(pairs + 2)
    expect(
      (
        await cms.count({
          collection: 'course-registrations',
          where: { status: { equals: 'approved' } },
        })
      ).totalDocs,
    ).toBe(1)
    const restart = performance.now()
    expect(await runCourseCycle(cms)).toBe(true)
    const recoveryMs = Math.round(performance.now() - restart)
    const { docs: jobs } = await cms.find({
      collection: 'course-email-outbox',
      pagination: false,
      depth: 0,
    })
    expect(jobs.filter((j) => j.status === 'sent')).toHaveLength(pairs + 2)
    expect(jobs.every((j) => ['sent', 'suppressed'].includes(j.status))).toBe(true)
    expect(network).not.toHaveBeenCalled()
    const maxQueueMs = Math.max(
      ...jobs.map((j) => Date.parse(j.updatedAt) - Date.parse(j.createdAt)),
    )
    const lockRetries = begin.mock.settledResults.filter((r) => r.type === 'rejected').length
    latency.sort((a, b) => a - b)
    console.info('Courses concurrency sample', {
      operations: latency.length,
      p50Ms: latency[Math.ceil(latency.length * 0.5) - 1],
      p95Ms: latency[Math.ceil(latency.length * 0.95) - 1],
      lockRetries,
      unexpectedFailures: errors.length,
      maxQueueMs,
      recoveryMs,
    })
  } finally {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
}, 60000)
