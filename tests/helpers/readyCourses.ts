import { sql } from '@payloadcms/db-sqlite'
import type { Payload } from 'payload'

export const version = '991@2026-01-01T00:00:00.000Z'
export async function readyCourses(payload: Payload) {
  await payload.updateGlobal({
    slug: 'site-settings',
    data: { smtp: { enabled: true, host: 'smtp.example.test', fromEmail: 'staff@example.test' } },
  })
  await payload.db.drizzle.run(
    sql`INSERT OR IGNORE INTO pages(id,title,slug,_status,updated_at) VALUES(991,'Datenschutz','datenschutz','published','2026-01-01T00:00:00.000Z')`,
  )
  const at = new Date().toISOString()
  await payload.db.drizzle.run(
    sql`UPDATE course_settings SET worker_heartbeat_at=${at}, worker_notifications_at=${at},worker_payments_at=${at},worker_drain_at=${at}`,
  )
}
