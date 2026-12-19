// @vitest-environment node
import { workerChild } from '../helpers/workerChild'
import { sql } from '@payloadcms/db-sqlite'
import { createLocalReq, getPayload, type Payload } from 'payload'
import { beforeAll, afterEach, expect, it, vi } from 'vitest'
import { persistNotifications, drainFormMail, retryFormMail } from '@/lib/trustred/deferred-email'
import { createLexicalTextContent } from '@/lib/trustred/lexical'
import { intakeReadiness } from '@/lib/trustred/courses/readiness'
import { runCourseCycle } from '@/lib/trustred/courses/scheduler'
import { submitRegistration } from '@/lib/trustred/courses/registration'
import config from '@/payload.config'
import { readyCourses, version } from '../helpers/readyCourses'

let cms: Payload
beforeAll(async () => {
  cms = await getPayload({ config: await config })
})
afterEach(() => vi.restoreAllMocks())

async function submit(presetKey: string, rollback = false) {
  const form = await cms.create({
    collection: 'forms',
    data: {
      presetKey,
      title: presetKey,
      confirmationMessage: createLexicalTextContent('Danke'),
      fields: [{ blockType: 'text', name: 'test', label: 'Test' }],
      emails: [
        {
          emailTo: 'one@example.test',
          cc: 'two@example.test',
          emailFrom: 'test@example.test',
          subject: 'Hello',
          message: createLexicalTextContent('Hallo'),
        },
      ],
    },
  })
  const req = await createLocalReq({}, cms)
  const transactionID = await cms.db.beginTransaction({ behavior: 'immediate' })
  if (transactionID === null) throw new Error('transaction required')
  req.transactionID = transactionID
  try {
    const id = await persistNotifications(req, () =>
      cms.create({
        collection: 'form-submissions',
        req,
        overrideAccess: true,
        data: { form: form.id, submissionData: [{ field: 'test', value: 'test' }] },
      }),
    )
    if (rollback) await cms.db.rollbackTransaction(transactionID)
    else await cms.db.commitTransaction(transactionID)
    return id
  } catch (error) {
    await cms.db.rollbackTransaction(transactionID)
    throw error
  }
}
it('loads the initial readiness panel before there is a settings row', async () => {
  expect((await intakeReadiness(cms)).issues.join(' ')).toContain('Kursdienst')
})

it.each(['contact', 'join'])(
  'recovers %s by recipient across worker restarts with Courses disabled',
  async (preset) => {
    const user = await cms.create({
      collection: 'users',
      context: { trustedUserProvisioning: true },
      data: {
        displayName: 'Test',
        email: preset + '@example.test',
        password: crypto.randomUUID(),
        roles: ['organization-admin'],
      },
    })
    const req = await createLocalReq({ user }, cms)
    const id = await submit(preset)
    const jobs = async () =>
      (
        await cms.find({
          collection: 'form-deliveries',
          where: { submission: { equals: id } },
          sort: 'id',
        })
      ).docs
    expect((await workerChild('disabled', id)).stdout).toContain('Sink calls 2')
    const skipped = await jobs()
    expect(skipped.map((job) => job.status)).toEqual(['skipped', 'skipped'])
    for (const job of skipped) await retryFormMail(req, job.id, job.updatedAt)
    expect((await workerChild('reject', id)).stdout).toContain('Sink calls 2')
    expect((await jobs()).map((job) => job.status)).toEqual(['queued', 'delivered'])
    await cms.db.drizzle.run(
      sql`UPDATE form_deliveries SET due='2000-01-01' WHERE submission=${id} AND status='queued'`,
    )
    expect((await workerChild('accept', id)).stdout).toContain('Sink calls 1')
    expect((await jobs()).map((job) => [job.status, job.attempt, job.message])).toEqual([
      ['delivered', 2, null],
      ['delivered', 1, null],
    ])
    await cms.delete({ collection: 'form-submissions', id })
    await cms.delete({
      collection: 'forms',
      id: (await cms.find({ collection: 'forms', where: { presetKey: { equals: preset } } }))
        .docs[0].id,
    })
  },
  60000,
)

it('commits per-recipient form jobs atomically and processes retries independently with Courses disabled', async () => {
  const smtp = vi
    .spyOn(cms, 'sendEmail')
    .mockResolvedValueOnce({ rejected: ['one@example.test'] })
    .mockResolvedValue({ accepted: ['two@example.test'] })
  const jobs = async () => (await cms.find({ collection: 'form-deliveries', sort: 'id' })).docs
  await submit('rollback', true)
  expect(await jobs()).toHaveLength(0)
  const id = await submit('contact')
  expect((await jobs()).map((j) => j.status)).toEqual(['queued', 'queued'])
  expect(smtp).not.toHaveBeenCalled()
  await runCourseCycle(cms)
  expect((await jobs()).map((j) => j.status)).toEqual(['queued', 'delivered'])
  await cms.db.drizzle.run(sql`UPDATE form_deliveries SET due='2000-01-01' WHERE status='queued'`)
  await Promise.all([drainFormMail(cms), drainFormMail(cms)])
  expect(smtp).toHaveBeenCalledTimes(3)
  expect((await jobs()).map((j) => j.status)).toEqual(['delivered', 'delivered'])
  await cms.delete({ collection: 'form-submissions', id })
  expect(await jobs()).toHaveLength(0)
})

it('requires an authorized explicit retry after skipped or uncertain SMTP outcomes', async () => {
  const smtp = vi
    .spyOn(cms, 'sendEmail')
    .mockResolvedValueOnce({ skipped: true })
    .mockRejectedValueOnce(new Error('private'))
    .mockResolvedValue({ accepted: ['one@example.test'] })
  const id = await submit('join')
  await drainFormMail(cms, id)
  const [first, second] = (await cms.find({ collection: 'form-deliveries', sort: 'id' })).docs
  expect([first.status, second.status]).toEqual(['skipped', 'uncertain'])
  await expect(
    retryFormMail(await createLocalReq({}, cms), first.id, first.updatedAt),
  ).rejects.toMatchObject({ status: 403 })
  const user = await cms.create({
    collection: 'users',
    context: { trustedUserProvisioning: true },
    data: {
      email: 'test@example.test',
      password: crypto.randomUUID(),
      displayName: 'Test',
      roles: ['organization-admin'],
    },
  })
  const req = await createLocalReq({ user }, cms)
  await retryFormMail(req, first.id, first.updatedAt)
  await expect(retryFormMail(req, first.id, first.updatedAt)).rejects.toMatchObject({ status: 409 })
  await drainFormMail(cms, id)
  expect(smtp).toHaveBeenCalledTimes(3)
  expect((await cms.findByID({ collection: 'form-deliveries', id: first.id })).audit).toMatchObject(
    [{ actor: user.id, previous: 'skipped' }],
  )
})

it('rechecks disclosure and individual worker checkpoints under the registration lock', async () => {
  await cms.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
  await readyCourses(cms)
  await cms.updateGlobal({ slug: 'course-settings', data: { mode: 'open' } })
  const course = await cms.create({
    collection: 'courses',
    data: {
      title: 'Test',
      description: 'Test',
      slug: 'test',
      location: 'Test',
      startsAt: '2099-01-01T10:00:00Z',
      endsAt: '2099-01-01T11:00:00Z',
      pricingType: 'free',
      status: 'active',
      capacity: 8,
      revision: 1,
    },
  })
  const register = async (disclosureVersion = version) =>
    submitRegistration(await createLocalReq({}, cms), course.id, {
      firstName: 'Test',
      lastName: 'Test',
      street: 'Test',
      houseNumber: '1',
      city: 'Test',
      postalCode: '12345',
      email: 'test@example.test',
      consentAccepted: true,
      disclosureVersion,
    })
  await expect(register('old')).rejects.toThrow('Datenschutz')
  for (const field of [
    'worker_payments_at',
    'worker_drain_at',
    'worker_notifications_at',
    'worker_heartbeat_at',
  ]) {
    await cms.db.drizzle.run(sql`UPDATE course_settings SET ${sql.identifier(field)}=NULL`)
    expect((await intakeReadiness(cms)).issues).toHaveLength(1)
    await expect(register()).rejects.toThrow('pausiert')
    await readyCourses(cms)
  }
  await cms.db.drizzle.run(sql`UPDATE pages SET _status='draft' WHERE id=991`)
  await expect(register()).rejects.toThrow('pausiert')
  await cms.db.drizzle.run(sql`UPDATE pages SET _status='published' WHERE id=991`)
  await register()
  expect((await cms.find({ collection: 'course-registrations' })).docs[0].disclosureVersion).toBe(
    version,
  )
})
