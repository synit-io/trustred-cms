import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { sql } from '@payloadcms/db-sqlite'
import type { Payload } from 'payload'
import { trustsProxyHeaders } from '../client-address'

// Next Request does not expose a trusted socket address. Use one conservative
// site-wide bucket unless a trusted proxy supplied the last forwarding hop.
export function courseAddress(headers: Headers) {
  if (!trustsProxyHeaders()) return null
  const ip = headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()
  if (!ip || ip.includes('%') || !isIP(ip)) return null
  if (isIP(ip) === 4) return ip
  return new URL('http://[' + ip + ']').hostname
}

// Each statement commits independently of registration, including failed submissions.
// A rejected attempt cannot extend the window. Accepted attempts renew it as in KV.
export async function limitCourseRequest(
  payload: Payload,
  headers: Headers,
  action: 'create' | 'resend' | 'confirm' | 'paypal' | 'paypal-callback',
  mailbox?: { courseId: number; email: string },
  now = Date.now(),
) {
  const db = payload.db.drizzle
  const address = courseAddress(headers)
  if (!address)
    payload.logger.warn(
      { event: 'courses.shared_limit', action },
      'No trusted client address. Applying a shared course limit.',
    )
  async function consume(scope: string, identity: string, limit: number, seconds: number) {
    const bucket = createHash('sha256')
      .update(scope + ':' + identity)
      .digest('hex')
    const expiry = now + seconds * 1000
    const rows = await db.all(sql`INSERT INTO course_rate_limits(bucket, attempts, expires_at)
      VALUES (${bucket}, 1, ${expiry})
      ON CONFLICT(bucket) DO UPDATE SET
        attempts = CASE WHEN expires_at <= ${now} THEN 1 ELSE attempts + 1 END,
        expires_at = excluded.expires_at
      WHERE attempts < ${limit} OR expires_at <= ${now}
      RETURNING attempts`)
    return rows.length ? 0 : seconds
  }
  // Both forms use the standalone registration budget, even across a price change.
  const scope = action === 'paypal' ? 'create' : action
  const ip = 'ip:' + (address ?? 'shared')
  const delay = await consume(scope, ip, action === 'paypal-callback' ? 60 : 20, 600)
  if (delay) return delay
  await db.run(sql`DELETE FROM course_rate_limits WHERE expires_at <= ${now}`)
  if (mailbox) {
    const wait = await consume(scope, 'email:' + mailbox.courseId + ':' + mailbox.email, 5, 3600)
    if (wait) return wait
  }
  return action === 'paypal' ? consume('paypal', ip, 20, 600) : 0
}
