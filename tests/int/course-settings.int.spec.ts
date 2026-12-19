// @vitest-environment node
import { readyCourses } from '../helpers/readyCourses'
import { getPayload, type Payload } from 'payload'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { courseFeatures, getCourseMode } from '@/lib/trustred/courses/settings'
import config from '@/payload.config'
import type { User } from '@/payload-types'

describe('Course module settings', () => {
  let payload: Payload
  let admin: User
  let editor: User

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    const createUser = (role: 'organization-admin' | 'editor') =>
      payload.create({
        collection: 'users',
        context: { trustedUserProvisioning: true },
        data: {
          displayName: role,
          email: role + '@example.test',
          password: crypto.randomUUID(),
          roles: [role],
        },
      })
    admin = await createUser('organization-admin')
    editor = await createUser('editor')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('defaults to inactive without SMTP or a worker and protects settings', async () => {
    expect(courseFeatures(await getCourseMode(payload))).toEqual({
      enabled: false,
      acceptsRegistrations: false,
      requiresWorker: false,
    })
    for (const user of [null, editor]) {
      const options = { slug: 'course-settings', user, overrideAccess: false } as const
      await expect(payload.findGlobal(options)).rejects.toMatchObject({ status: 403 })
      await expect(
        payload.updateGlobal({ ...options, data: { mode: 'paused', paymentsEnabled: true } }),
      ).rejects.toMatchObject({ status: 403 })
    }
    const settings = await payload.findGlobal({
      slug: 'course-settings',
      overrideAccess: false,
      user: admin,
    })
    expect(settings).toMatchObject({
      mode: 'disabled',
      paymentsEnabled: false,
      paymentEnvironment: 'sandbox',
      defaultCurrency: 'EUR',
    })
  })

  it('requires an independent worker heartbeat and valid mail and origin before opening', async () => {
    const update = (mode: 'disabled' | 'paused' | 'open') =>
      payload.updateGlobal({
        slug: 'course-settings',
        overrideAccess: false,
        user: admin,
        data: { mode, workerHeartbeatAt: new Date().toISOString() },
      })
    await update('paused')
    await expect(update('open')).rejects.toThrow('Kursdienst')
    const heartbeat = (minutesAgo: number) =>
      payload.updateGlobal({
        slug: 'course-settings',
        data: { workerHeartbeatAt: new Date(Date.now() - minutesAgo * 60_000).toISOString() },
      })
    await heartbeat(11)
    await expect(update('open')).rejects.toThrow('Kursdienst')
    await heartbeat(0)
    await expect(update('open')).rejects.toThrow('SMTP')
    await payload.updateGlobal({
      slug: 'site-settings',
      data: { smtp: { enabled: true, host: 'smtp.example.test', fromEmail: 'info@example.test' } },
    })
    vi.stubEnv('TRUSTRED_PUBLIC_ORIGIN', 'https://example.test/invalid')
    await expect(update('open')).rejects.toThrow('Webadresse')
    vi.stubEnv('TRUSTRED_PUBLIC_ORIGIN', 'https://example.test')
    await expect(update('open')).rejects.toThrow('datenschutz')
    await readyCourses(payload)
    await update('open')
    expect(courseFeatures(await getCourseMode(payload)).acceptsRegistrations).toBe(true)
    const course = await payload.create({
      collection: 'courses',
      data: {
        title: 'Erste Hilfe',
        slug: 'erste-hilfe',
        description: 'Test',
        location: 'Halle',
        startsAt: '2099-01-01T10:00:00Z',
        endsAt: '2099-01-01T12:00:00Z',
        capacity: 10,
        pricingType: 'free',
        status: 'archived',
        revision: 1,
      },
    })
    const job = await payload.create({
      collection: 'course-notifications',
      data: {
        course: course.id,
        courseSnapshot: { id: course.id },
        event: 'course_cancelled',
        recipientCount: 0,
        cutoffAt: new Date().toISOString(),
      },
    })
    await expect(update('disabled')).rejects.toThrow('pausieren')
    await update('paused')
    expect(courseFeatures(await getCourseMode(payload))).toEqual({
      enabled: true,
      acceptsRegistrations: false,
      requiresWorker: true,
    })
    await expect(update('disabled')).rejects.toThrow('Offene Kursvorgänge')
    const retained = await payload.findByID({ collection: 'course-notifications', id: job.id })
    expect(retained.event).toBe('course_cancelled')
    expect(retained.completedAt).toBeFalsy()
    await payload.update({
      collection: 'course-notifications',
      id: job.id,
      data: { completedAt: new Date().toISOString() },
    })
    await update('disabled')
    expect(await getCourseMode(payload)).toBe('disabled')
  })
})
