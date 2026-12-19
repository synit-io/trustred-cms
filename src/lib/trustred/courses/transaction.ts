import { setTimeout as delay } from 'node:timers/promises'
import {
  APIError,
  commitTransaction,
  initTransaction,
  killTransaction,
  type PayloadRequest,
} from 'payload'

import { getCoursePermissions } from '@/access/courses'
import { getCourseMode } from './settings'

// Retry only lock acquisition or one atomic SQLite statement, never a
// transaction body, commit or SMTP call. Drizzle can wrap the native error.
export async function retryBusy<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await work()
    } catch (error) {
      if (
        attempt >= 5 ||
        !(error instanceof Error) ||
        !/SQLITE_BUSY|database is locked/i.test(String(error.cause ?? error.message))
      )
        throw error
      await delay(25 * 2 ** attempt)
    }
  }
}

async function begin(req: PayloadRequest) {
  if (req.transactionID) {
    if (!(await req.transactionID)) throw new Error('Missing parent transaction')
    return false
  }
  return retryBusy(async () => {
    try {
      if (!(await initTransaction(req))) throw new Error('Courses require database transactions')
      return true
    } catch (error) {
      // Payload stores the pending promise on req even when acquisition rejects.
      delete req.transactionID
      throw error
    }
  })
}

type Work<T> = (req: PayloadRequest) => Promise<T>
type Permission = 'canManageCourses' | 'canReviewCourses'

// A failed, overlapping libSQL writer can invalidate a subsequent commit on
// the same client. Serialize local course writers before BEGIN. SQLite still
// arbitrates across processes. Nested operations share their parent's lock.
const writers = new WeakMap<PayloadRequest['payload'], Promise<void>>()

async function run<T>(req: PayloadRequest, work: Work<T>, permission?: Permission): Promise<T> {
  if (req.transactionID) return transact(req, work, permission)
  const { payload } = req
  const previous = writers.get(payload)
  let release!: () => void
  const promise = new Promise<void>((resolve) => {
    release = resolve
  })
  writers.set(payload, promise)
  try {
    await previous
    return await transact(req, work, permission)
  } finally {
    if (writers.get(payload) === promise) writers.delete(payload)
    release()
  }
}

// The caller owning the outer transaction must propagate errors to rollback.
// Anonymous registration commands enforce their own eligibility under this lock.
async function transact<T>(
  req: PayloadRequest,
  work: Work<T>,
  permission?: Permission,
): Promise<T> {
  const actor = req.user
  const denied = () => new APIError('Kein Zugriff auf die Kursverwaltung.', 403)
  if (permission && !getCoursePermissions(actor)[permission]) throw denied()
  const ownsTransaction = await begin(req)
  try {
    if ((await getCourseMode(req.payload, req)) === 'disabled') throw denied()
    if (permission) {
      if (!actor) throw denied()
      // The session may predate a revocation. Read only the caller's current grants.
      const current = await req.payload.findByID({
        collection: 'users',
        id: actor.id,
        depth: 0,
        req,
        overrideAccess: true,
        select: { roles: true },
      })
      if (!getCoursePermissions(current)[permission]) throw denied()
      req.user = { ...actor, roles: current.roles }
    }
    const result = await work(req)
    if (ownsTransaction) await commitTransaction(req)
    return result
  } catch (error) {
    if (ownsTransaction) await killTransaction(req)
    throw error
  }
}

export function withCourseTransaction<T>(req: PayloadRequest, work: Work<T>) {
  return run(req, work, 'canManageCourses')
}

export function withReviewTransaction<T>(req: PayloadRequest, work: Work<T>) {
  return run(req, work, 'canReviewCourses')
}

export function withRegistrationTransaction<T>(req: PayloadRequest, work: Work<T>) {
  return run(req, work)
}
