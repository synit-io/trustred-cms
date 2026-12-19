import { randomUUID } from 'node:crypto'
import { sql } from '@payloadcms/db-sqlite'
import { APIError, createLocalReq, type PayloadRequest } from 'payload'

import { getCoursePermissions, courseRoles, type CourseRole } from '@/access/courses'
import { trustredRoles, userHasRole } from '@/access/hasRole'
import { getPublicOrigin } from '@/lib/trustred/environment'
import { isValidEmailAddress } from '@/lib/trustred/email-address'
import { getCourseMode } from './settings'
import { withCourseTransaction } from './transaction'

function isCourseRole(value: string): value is CourseRole {
  return courseRoles.some((role) => role === value)
}

export async function listCourseStaff(req: PayloadRequest, requestedPage = 1) {
  if (
    !req.user ||
    !getCoursePermissions(req.user).canManageCourses ||
    (await getCourseMode(req.payload, req)) === 'disabled'
  )
    throw new APIError('Kein Zugriff auf die Kurszugänge.', 403)

  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage <= 1_000_000
      ? requestedPage
      : 1
  const limit = 25
  // Expose only explicit course grants. Never list protected CMS administrators
  // or unrelated roles, even when the account also holds a course grant.
  const rows = await req.payload.db.drizzle.all<{ email: string; role: CourseRole }>(sql`
    SELECT u.email, CASE
      WHEN MAX(r.value='course-admin') THEN 'course-admin'
      WHEN MAX(r.value='course-approver') THEN 'course-approver'
      ELSE 'course-viewer' END AS role
    FROM users u JOIN users_roles r ON r.parent_id=u.id
    WHERE r.value IN ('course-admin','course-approver','course-viewer')
      AND NOT EXISTS (SELECT 1 FROM users_roles p WHERE p.parent_id=u.id
        AND p.value IN ('organization-admin','super-admin'))
      AND EXISTS (SELECT 1 FROM users_roles a WHERE a.parent_id=${req.user.id}
        AND a.value IN ('course-admin','organization-admin','super-admin'))
    GROUP BY u.id ORDER BY u.email, u.id LIMIT ${limit + 1} OFFSET ${(page - 1) * limit}
  `)
  return { docs: rows.slice(0, limit), page, hasNext: rows.length > limit }
}

export async function changeCourseStaff(req: PayloadRequest, emailInput: string, action: string) {
  const email = emailInput.trim().toLowerCase()
  if (
    email.length > 254 ||
    /[<>]/.test(email) ||
    !isValidEmailAddress(email) ||
    (action !== 'revoke' && !isCourseRole(action))
  )
    return 'invalid'

  // The invitation must be sent only after this command owns and commits the write.
  if (req.transactionID) throw new Error('Staff changes require a standalone transaction')
  const { payload } = req
  const result = await withCourseTransaction(req, async (current) => {
    // The operator cannot browse Users. Limit this system operation to a single
    // normalized address and explicit course roles in the authorized transaction.
    const system = await createLocalReq(
      {
        context: { trustedUserProvisioning: true, actorId: current.user!.id },
      },
      payload,
    )
    system.transactionID = current.transactionID
    const {
      docs: [target],
    } = await payload.find({
      collection: 'users',
      req: system,
      overrideAccess: true,
      where: { email: { equals: email } },
      limit: 1,
      depth: 0,
    })
    const elevated = userHasRole(current.user, trustredRoles.settings)
    if (
      target?.id === current.user!.id ||
      userHasRole(target, trustredRoles.settings) ||
      (!elevated && (action === 'course-admin' || target?.roles.includes('course-admin')))
    )
      return 'denied'

    if (action === 'revoke') {
      if (!target?.roles.some(isCourseRole)) return 'invalid'
      const remaining = target.roles.filter((role) => !isCourseRole(role))
      await payload.update({
        collection: 'users',
        id: target.id,
        req: system,
        overrideAccess: true,
        data: remaining.length
          ? { roles: remaining }
          : { roles: ['course-inactive'], sessions: [] },
      })
      return 'revoked'
    }

    if (target) {
      const remaining = target.roles.filter(
        (role) => !isCourseRole(role) && role !== 'course-inactive',
      )
      await payload.update({
        collection: 'users',
        id: target.id,
        req: system,
        overrideAccess: true,
        data: { roles: [...remaining, action] },
      })
      return 'granted'
    }

    await payload.create({
      collection: 'users',
      req: system,
      overrideAccess: true,
      data: { displayName: email, email, roles: [action], password: randomUUID() },
    })
    const token = await payload.forgotPassword({
      collection: 'users',
      data: { email },
      disableEmail: true,
      req: system,
    })
    if (!token) throw new Error('Could not create course invitation')
    return { token }
  })

  if (typeof result === 'string') return result
  const { routes, admin } = payload.config
  const activation = getPublicOrigin() + routes.admin + admin.routes.reset + '/' + result.token
  try {
    const delivery = await payload.sendEmail({
      to: email,
      subject: 'Einladung zur Kursverwaltung',
      text: `Bitte lege innerhalb einer Stunde dein Passwort fest.\n${activation}\n\nAnmeldung unter ${getPublicOrigin()}/manage/login`,
    })
    if (delivery && typeof delivery === 'object' && 'skipped' in delivery && delivery.skipped)
      return 'unsent'
    return 'invited'
  } catch {
    return 'unsent'
  }
}
