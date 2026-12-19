import { sql } from '@payloadcms/db-sqlite'
import type { Payload, PayloadRequest } from 'payload'
import { isValidSenderAddress } from '../email-address'
import { getPublicOrigin } from '../environment'
import { isCourseDemo } from './demo'
import { paymentCaseDb } from './payment-cases'
import { hasRecentHeartbeat, taskNames, maxHeartbeatAge } from './worker-health'

export async function intakeReadiness(payload: Payload, req?: PayloadRequest) {
  if (isCourseDemo()) return { issues: [] as string[], version: 'demo' }
  const db = req ? await paymentCaseDb(req) : payload.db.drizzle
  const now = Date.now()
  const [row] = await db.all<{
    heartbeat: string
    payments: string
    notifications: string
    drain: string
    version: string | null
    sender: string
    enabled: number
    host: string
    port: number
    backlog: number
  }>(sql`SELECT worker_heartbeat_at heartbeat,worker_payments_at payments,worker_notifications_at notifications,worker_drain_at drain,
 (SELECT id||'@'||updated_at FROM pages WHERE slug='datenschutz' AND _status='published' AND parent_id IS NULL) version,
 s.smtp_enabled enabled,s.smtp_host host,coalesce(s.smtp_port,587) port,
 coalesce(nullif(trim(s.smtp_from_email),''),s.contact_email) sender,
 EXISTS(SELECT 1 FROM course_email_outbox WHERE status='queued' AND created_at<${new Date(now - maxHeartbeatAge).toISOString()}
 AND (last_error IS NOT NULL OR coalesce(next_attempt_at,created_at)<=${new Date(now).toISOString()})) backlog
 FROM (SELECT 1) LEFT JOIN course_settings ON 1=1 LEFT JOIN site_settings s ON 1=1 LIMIT 1`)
  const issues: string[] = []
  if (!hasRecentHeartbeat(row?.heartbeat, now))
    issues.push('Der Kursdienst ist nicht bereit. Worker starten oder neu starten.')
  try {
    getPublicOrigin()
  } catch {
    issues.push('Die öffentliche Webadresse ist ungültig. TRUSTRED_PUBLIC_ORIGIN prüfen.')
  }
  if (
    !row?.enabled ||
    !row.host?.trim() ||
    !Number.isInteger(row.port) ||
    row.port < 1 ||
    row.port > 65535 ||
    !isValidSenderAddress(row.sender ?? '')
  )
    issues.push('Bitte zuerst den SMTP-Versand konfigurieren.')
  if (!row?.version) issues.push('Bitte die Seite /datenschutz auf oberster Ebene veröffentlichen.')
  for (const task of ['payments', 'notifications', 'drain'] as const) {
    if (!hasRecentHeartbeat(row?.[task], now))
      issues.push(
        'Kursdienst prüfen – ' + taskNames[task] + ' seit über zehn Minuten nicht bestätigt.',
      )
  }
  if (row?.backlog) issues.push('Versandrückstand über zehn Minuten. E-Mail-Warteschlange prüfen.')
  return { issues, version: row?.version ?? '' }
}
