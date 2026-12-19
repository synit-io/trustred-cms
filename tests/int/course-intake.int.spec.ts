// @vitest-environment node
import { createClient } from '@libsql/client'
import { getPayload, type Payload } from 'payload'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'

import { POST } from '@/app/(frontend)/kurse/aktion/[action]/route'
import {
  parseCourseForm,
  parseMailbox,
  readCourseBody,
  registrationFields,
} from '@/lib/trustred/courses/intake'
import { courseAddress, limitCourseRequest } from '@/lib/trustred/courses/intake-limits'
import config from '@/payload.config'

let payload: Payload
const origin = 'http://localhost:3000'
const data = {
  courseId: '1',
  firstName: 'Marie',
  lastName: 'Muster',
  street: 'Weg',
  houseNumber: '1',
  city: 'Berlin',
  postalCode: '10115',
  email: 'Marie+Hilfe@Example.Test',
  consentAccepted: 'on',
}
const form = (changes: Record<string, string> = {}) => new URLSearchParams({ ...data, ...changes })

beforeAll(async () => {
  payload = await getPayload({ config: await config })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

it('accepts one exact mailbox and affirmative consent, never client-supplied decisions or money', () => {
  expect(parseCourseForm(form(), 'create')).toMatchObject({
    email: 'marie+hilfe@example.test',
    input: { phone: '', consentAccepted: true },
  })
  for (const email of [
    'Name <m@example.test>',
    'm@x.test,b@y.test',
    'a..b@x.test',
    'a@-x.test',
    'a@x',
    'a@x.test\nb@x.test',
    'a'.repeat(65) + '@x.test',
  ])
    expect(() => parseMailbox(email)).toThrow()
  for (const key of ['status', 'price', 'feeAmountCents', 'paymentStatus', 'approved'])
    expect(() => parseCourseForm(form({ [key]: 'paid' }), 'create')).toThrow()
  for (const [key, limit] of Object.entries({ ...registrationFields, courseId: 100 }))
    expect(() => parseCourseForm(form({ [key]: 'a'.repeat(limit + 1) }), 'create')).toThrow()
  for (const value of ['', 'false', 'true', '1'])
    expect(() => parseCourseForm(form({ consentAccepted: value }), 'create')).toThrow()
  const duplicate = form()
  duplicate.append('consentAccepted', 'on')
  expect(() => parseCourseForm(duplicate, 'create')).toThrow()
})

it('counts streamed bytes even without an accurate Content-Length', async () => {
  const read = (bytes: number, size?: string) =>
    readCourseBody(
      new Request(origin, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          ...(size ? { 'content-length': size } : {}),
        },
        body: 'a'.repeat(bytes),
      }),
    )
  await expect(read(65536)).resolves.toBeDefined()
  await expect(read(65537)).rejects.toMatchObject({ status: 413 })
  await expect(read(65537, '1')).rejects.toMatchObject({ status: 413 })
  await expect(read(1, '65537')).rejects.toMatchObject({ status: 413 })
})

it('accepts only a valid last hop from a trusted proxy', () => {
  const ip = (value: string) =>
    courseAddress(new Headers({ 'x-forwarded-for': value, 'x-real-ip': '203.0.113.1' }))
  vi.stubEnv('TRUSTRED_TRUST_PROXY', 'false')
  expect(ip('192.0.2.1')).toBeNull()
  vi.stubEnv('TRUSTRED_TRUST_PROXY', 'true')
  expect(ip('198.51.100.1, 192.0.2.1')).toBe('192.0.2.1')
  expect(ip('2001:0db8::1')).toBe(ip('2001:db8::1'))
  for (const header of ['', '198.51.100.1,', 'not-an-ip', '::1%1']) expect(ip(header)).toBeNull()
})

it('persists separate operation limits, protects direct deployments and cleans expired entries', async () => {
  vi.stubEnv('TRUSTRED_TRUST_PROXY', 'false')
  const warning = vi.spyOn(payload.logger, 'warn').mockImplementation(() => {})
  const call = (i: number, now: number, action: 'create' | 'resend' = 'create') =>
    limitCourseRequest(
      payload,
      new Headers({ 'x-forwarded-for': '192.0.2.' + i }),
      action,
      { courseId: 1, email: 'u' + i + '@example.test' },
      now,
    )
  const now = Date.now()
  for (let i = 0; i < 5; i++) expect(await call(1, now)).toBe(0)
  expect(await call(1, now)).toBe(3600)
  expect(await call(1, now, 'resend')).toBe(0)
  for (let i = 2; i <= 15; i++) expect(await call(i, now)).toBe(0)
  expect(await call(16, now)).toBe(600)
  expect(warning).toHaveBeenCalledWith(
    { event: 'courses.shared_limit', action: 'create' },
    expect.any(String),
  )
  expect(JSON.stringify(warning.mock.calls)).not.toMatch(/example.test|192\.0/)
  const inspect = async () => {
    const db = createClient({ url: process.env.DATABASE_URL! })
    try {
      return (await db.execute('SELECT bucket, attempts FROM course_rate_limits')).rows
    } finally {
      db.close()
    }
  }
  const rows = await inspect()
  expect(rows.some((row) => row.attempts === 20)).toBe(true)
  expect(rows.every((row) => /^[0-9a-f]{64}$/.test(String(row.bucket)))).toBe(true)
  expect(await call(1, now + 600000)).toBe(3600)
  expect(await call(1, now + 3600000)).toBe(0)
  expect(await inspect()).toHaveLength(2)
})

it('enforces origin, hides disabled intake, masks reissue matches and never follows a redirect parameter', async () => {
  vi.stubEnv('TRUSTRED_TRUST_PROXY', 'true')
  const send = (value: string, body: URLSearchParams, action = 'resend') =>
    POST(
      new Request(origin + '/kurse/aktion/' + action + '?next=https://example.test', {
        method: 'POST',
        headers: { origin: value, 'x-forwarded-for': '192.0.2.70' },
        body,
      }),
      { params: Promise.resolve({ action }) },
    )
  const resend = new URLSearchParams({ email: data.email, courseId: '1' })
  for (const value of ['', 'https://example.test', origin + '.example.test'])
    expect((await send(value, resend)).status).toBe(403)
  expect((await send(origin, resend)).status).toBe(404)
  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
  expect((await send(origin, form(), 'create')).status).toBe(409)
  const unknown = await send(origin, resend)
  expect(unknown.status).toBe(200)
  expect(unknown.headers.get('cache-control')).toContain('no-store')
  expect(unknown.headers.has('location')).toBe(false)
  resend.set('website', 'bot')
  expect(await (await send(origin, resend)).text()).toBe(await unknown.text())
  for (let i = 0; i < 3; i++) expect((await send(origin, resend)).status).toBe(200)
  const blocked = await send(origin, resend)
  expect(blocked.status).toBe(429)
  expect(blocked.headers.get('retry-after')).toBe('3600')
})

it('shares registration limits across free and paid forms while keeping resend independent', async () => {
  vi.stubEnv('TRUSTRED_TRUST_PROXY', 'true')
  const headers = new Headers({ 'x-forwarded-for': '192.0.2.91' })
  const now = Date.now()
  const attempt = (action: 'paypal' | 'create' | 'resend', courseId = 1) =>
    limitCourseRequest(payload, headers, action, { courseId, email: 'shared@example.test' }, now)
  for (let i = 0; i < 5; i++) expect(await attempt(i % 2 ? 'create' : 'paypal')).toBe(0)
  expect(await attempt('create')).toBe(3600)
  expect(await attempt('paypal')).toBe(3600)
  for (let i = 0; i < 13; i++) expect(await attempt('create', i + 2)).toBe(0)
  expect(await attempt('paypal', 20)).toBe(600)
  expect(await attempt('resend')).toBe(0)
})

it('separates checkout creation and callback address budgets and validates quoted prices', async () => {
  vi.stubEnv('TRUSTRED_TRUST_PROXY', 'true')
  const headers = new Headers({ 'x-forwarded-for': '192.0.2.90' })
  const now = Date.now()
  for (const [action, limit] of [
    ['paypal', 20],
    ['paypal-callback', 60],
  ] as const) {
    for (let i = 0; i < limit; i++)
      expect(await limitCourseRequest(payload, headers, action, undefined, now)).toBe(0)
    expect(await limitCourseRequest(payload, headers, action, undefined, now)).toBe(600)
    expect(await limitCourseRequest(payload, headers, action, undefined, now + 600000)).toBe(0)
  }
  expect(parseCourseForm(form({ amountCents: '1200', currency: 'EUR' }), 'paypal')).toMatchObject({
    quote: { amountCents: 1200, currency: 'EUR' },
  })
  for (const amountCents of ['0', '1200.0', '-1', '1e3', ''])
    expect(() => parseCourseForm(form({ amountCents, currency: 'EUR' }), 'paypal')).toThrow()
})
