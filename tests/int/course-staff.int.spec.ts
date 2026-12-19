// @vitest-environment node
import { createLocalReq, getPayload, type Payload } from 'payload'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { getCoursePermissions, getManagementAccess } from '@/access/courses'
import { deliveryHistory } from '@/lib/trustred/courses/history'
import { courseOperations } from '@/lib/trustred/courses/operations'
import { listParticipants } from '@/lib/trustred/courses/participant-lists'
import { paymentReviews } from '@/lib/trustred/courses/payment-review'
import { courseOverview, listCourses } from '@/lib/trustred/courses/queries'
import { registrationExport } from '@/lib/trustred/courses/registration-export'
import { changeCourseStaff, listCourseStaff } from '@/lib/trustred/courses/staff'
import config from '@/payload.config'
import type { User } from '@/payload-types'

describe('Course workspace grants', () => {
  let payload: Payload
  let manager: User
  let editor: User
  let admin: User
  const provision = (roles: User['roles']) =>
    payload.create({
      collection: 'users',
      context: { trustedUserProvisioning: true },
      data: {
        displayName: 'Test',
        email: crypto.randomUUID() + '@example.test',
        password: crypto.randomUUID(),
        roles,
      },
    })
  const change = async (user: User, target: string, role: string) =>
    changeCourseStaff(await createLocalReq({ user }, payload), target, role)

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    manager = await provision(['course-admin'])
    editor = await provision(['editor'])
    admin = await provision(['super-admin'])
    await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
  })

  it('keeps course permissions separate from editorial access', async () => {
    for (const [roles, editorial, view, review, manage] of [
      [[], false, false, false, false],
      [['course-inactive'], false, false, false, false],
      [['course-viewer'], false, true, false, false],
      [['course-approver'], false, true, true, false],
      [['course-admin'], false, true, true, true],
      [['editor'], true, false, false, false],
      [['support'], true, false, false, false],
      [['operations'], true, false, false, false],
      [['editor', 'course-viewer'], true, true, false, false],
      [['organization-admin'], true, true, true, true],
      [['super-admin'], true, true, true, true],
    ] as const) {
      const user = roles.length ? { ...editor, roles: [...roles] } : null
      const req = await createLocalReq({ user: user ?? undefined }, payload)
      async function access(work: Promise<unknown>, allowed: boolean) {
        if (allowed) await expect(work).resolves.toBeDefined()
        else await expect(work).rejects.toMatchObject({ status: 403 })
      }
      await access(courseOverview(req), view)
      await access(listCourses(req, {}, 'Europe/Berlin'), view)
      await access(listParticipants(req, {}, 'Europe/Berlin'), view)
      await access(listParticipants(req, {}, 'Europe/Berlin', true), view)
      await access(deliveryHistory(req), review)
      await access(courseOperations(req), review)
      await access(paymentReviews(req), review)
      await access(
        registrationExport(req, new URLSearchParams()).then((r) => r.text()),
        review,
      )
      await access(listCourseStaff(req), manage)
      if (!manage) await access(changeCourseStaff(req, manager.email, 'revoke'), false)
      expect(getCoursePermissions(user)).toEqual({
        canViewCourses: view,
        canReviewCourses: review,
        canManageCourses: manage,
      })
      expect(await getManagementAccess(payload, user)).toEqual({
        editorial,
        courses: view,
        landing: editorial ? '/manage' : view ? '/manage/courses' : null,
      })
    }
    await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'disabled' } })
    try {
      expect((await getManagementAccess(payload, manager)).landing).toBeNull()
      await expect(change(manager, editor.email, 'course-viewer')).rejects.toMatchObject({
        status: 403,
      })
    } finally {
      await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
    }
  })

  it('limits grants to course roles and preserves unrelated privileges', async () => {
    await expect(change(editor, manager.email, 'revoke')).rejects.toMatchObject({ status: 403 })
    expect(await change(manager, manager.email, 'revoke')).toBe('denied')
    expect(await change(manager, admin.email, 'revoke')).toBe('denied')
    expect(await change(manager, editor.email, 'super-admin')).toBe('invalid')
    expect(await change(manager, editor.email, 'course-admin')).toBe('denied')
    expect(await change(manager, editor.email.toUpperCase(), 'course-approver')).toBe('granted')
    const roles = async () => (await payload.findByID({ collection: 'users', id: editor.id })).roles
    expect(await roles()).toEqual(['editor', 'course-approver'])
    expect(await change(manager, editor.email, 'revoke')).toBe('revoked')
    expect(await roles()).toEqual(['editor'])
    for (const collection of ['users', 'form-submissions', 'warning-presets'] as const) {
      await expect(
        payload.find({ collection, user: manager, overrideAccess: false }),
      ).rejects.toMatchObject({ status: 403 })
    }
  })

  it('lists only explicit course grants for current managers without leaking unrelated account data', async () => {
    const mixed = await provision(['editor', 'course-viewer', 'course-approver'])
    const protectedAccount = await provision(['organization-admin', 'course-viewer'])
    const staff = async (user: User) => listCourseStaff(await createLocalReq({ user }, payload))
    const { docs } = await staff(manager)
    expect(docs).toContainEqual({ email: mixed.email, role: 'course-approver' })
    expect(docs).toContainEqual({ email: manager.email, role: 'course-admin' })
    expect(docs.map((row) => row.email)).not.toContain(protectedAccount.email)
    expect(docs.map((row) => row.email)).not.toContain(editor.email)
    await expect(staff(mixed)).rejects.toMatchObject({ status: 403 })
    await expect(staff(editor)).rejects.toMatchObject({ status: 403 })
    const stale = await provision(['course-admin'])
    expect(await change(admin, stale.email, 'revoke')).toBe('revoked')
    expect((await staff(stale)).docs).toEqual([])
    expect(await change(manager, mixed.email, 'revoke')).toBe('revoked')
    expect((await staff(manager)).docs.map((row) => row.email)).not.toContain(mixed.email)
  })

  it('reports skipped mail and never requests a password reset for a shared account', async () => {
    const send = vi.spyOn(payload, 'sendEmail').mockResolvedValue({ skipped: true })
    const reset = vi.spyOn(payload, 'forgotPassword')
    try {
      expect(await change(manager, 'unsent@example.test', 'course-approver')).toBe('unsent')
      expect(await change(manager, editor.email, 'course-viewer')).toBe('granted')
      expect(reset).toHaveBeenCalledOnce()
      expect(send).toHaveBeenCalledOnce()
    } finally {
      send.mockRestore()
      reset.mockRestore()
    }
  })

  it('invites a new account via Payload and revokes access without deleting it', async () => {
    const email = 'staff@example.test'
    const send = vi.spyOn(payload, 'sendEmail').mockResolvedValue({})
    try {
      expect(await change(manager, email, 'course-viewer')).toBe('invited')
      expect(send).toHaveBeenCalledOnce()
      const text = String(send.mock.calls[0][0].text)
      const token = text.match(/reset\/([^\s]+)/)?.[1]
      expect(Boolean(token)).toBe(true)
      const password = crypto.randomUUID()
      await payload.resetPassword({
        collection: 'users',
        overrideAccess: false,
        data: { token: token!, password },
      })
      const login = await payload.login({ collection: 'users', data: { email, password } })
      if (!login.user) throw new Error('Expected activated account')
      expect(login.user.roles).toEqual(['course-viewer'])
      expect(await change(manager, email, 'revoke')).toBe('revoked')
      const target = await payload.findByID({ collection: 'users', id: login.user.id })
      expect(target.roles).toEqual(['course-inactive'])
      expect((await getManagementAccess(payload, target)).landing).toBeNull()
      const headers = new Headers({ authorization: 'JWT ' + login.token })
      expect((await payload.auth({ headers })).user).toBeNull()
    } finally {
      send.mockRestore()
    }
  })

  it('keeps content and private settings outside course-only grants', async () => {
    const cms = payload
    for (const role of [
      'course-admin',
      'course-approver',
      'course-viewer',
      'course-inactive',
    ] as const) {
      const user: User = { ...manager, roles: [role] }
      const access = { user, overrideAccess: false } as const
      await expect(cms.findVersions({ collection: 'pages', ...access })).rejects.toMatchObject({
        status: 403,
      })
      await expect(cms.findGlobal({ slug: 'course-settings', ...access })).rejects.toMatchObject({
        status: 403,
      })
      await expect(cms.find({ collection: 'form-submissions', ...access })).rejects.toMatchObject({
        status: 403,
      })
      await expect(cms.find({ collection: 'warning-presets', ...access })).rejects.toMatchObject({
        status: 403,
      })
      await expect(
        cms.create({ collection: 'media', data: { alt: 'test', category: 'general' }, ...access }),
      ).rejects.toMatchObject({ status: 403 })
    }
  })
})
