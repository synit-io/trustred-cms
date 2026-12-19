import { AsyncLocalStorage } from 'node:async_hooks'
import { sql } from '@payloadcms/db-sqlite'
import { APIError, type Payload, type PayloadRequest } from 'payload'
import { trustredRoles, userHasRole } from '@/access/hasRole'
import { parseEmailAddressList } from './email-address'
import { retryBusy } from './courses/transaction'

type Message = {
  to: string
  cc?: string
  bcc?: string
  html: string
  replyTo: string
  subject: string
}
const pending = new AsyncLocalStorage<Message[]>()

// Capture the plugin's rendered messages before its catch-and-log delivery loop.
// Outside the submission service, keep the plugin's normal behavior.
export function collectNotifications<T extends Message>(messages: T[]) {
  const queue = pending.getStore()
  if (!queue) return messages
  queue.push(...messages)
  return []
}

export async function persistNotifications(
  req: PayloadRequest,
  create: () => Promise<{ id: number }>,
) {
  if (!req.transactionID) throw new Error('Notification transaction required')
  const queue: Message[] = []
  const submission = await pending.run(queue, create)
  const form = await req.payload.findByID({
    collection: 'form-submissions',
    id: submission.id,
    req,
    depth: 0,
    overrideAccess: true,
  })
  const config = await req.payload.findByID({
    collection: 'forms',
    id: Number(form.form),
    req,
    depth: 0,
    overrideAccess: true,
  })
  if (queue.length !== (config.emails?.length ?? 0))
    throw new Error('Form notification rendering failed')
  for (const { to, cc, bcc, html, replyTo, subject } of queue) {
    const { addresses, invalid } = parseEmailAddressList([to, cc, bcc].filter(Boolean).join(','))
    const recipients = new Set([...addresses, ...invalid])
    if (!recipients.size) recipients.add('–')
    for (const recipient of recipients) {
      const valid =
        addresses.includes(recipient) &&
        !/[\r\n]/.test(recipient) &&
        !recipient.includes('@trustred.local')
      await req.payload.create({
        collection: 'form-deliveries',
        req,
        overrideAccess: true,
        data: {
          submission: submission.id,
          recipient,
          status: valid ? 'queued' : 'skipped',
          attempt: 0,
          message: valid ? { html, replyTo, subject } : null,
          due: valid ? new Date().toISOString() : null,
        },
      })
    }
  }
  return submission.id
}

type Claimed = { id: number; recipient: string; message: string; attempt: number; due: string }
async function send(payload: Payload, job: Claimed) {
  try {
    const { subject, html, replyTo } = JSON.parse(job.message)
    const result: unknown = await payload.sendEmail({ to: job.recipient, subject, html, replyTo })
    if (result && typeof result === 'object') {
      if ('skipped' in result && result.skipped) return 'skipped'
      if ('accepted' in result && Array.isArray(result.accepted) && result.accepted.length === 1)
        return 'delivered'
      if ('rejected' in result && Array.isArray(result.rejected) && result.rejected.length)
        return 'failed'
    }
  } catch (error) {
    // Retry only definite SMTP rejection or failures before transmission.
    if (
      error instanceof Error &&
      (('responseCode' in error && Number(error.responseCode) >= 400) ||
        ('code' in error &&
          ['ECONNREFUSED', 'EDNS', 'EAUTH', 'EENVELOPE'].includes(String(error.code))))
    )
      return 'failed'
  }
  return 'uncertain'
}

export async function drainFormMail(
  payload: Payload,
  submission?: number,
  limit = 20,
  stop = () => false,
) {
  const db = payload.db.drizzle
  // A crash after SMTP acceptance cannot safely trigger an automatic resend.
  await retryBusy(() =>
    db.run(sql`UPDATE form_deliveries SET status='uncertain',due=NULL
 WHERE status='sending' AND due<=${new Date().toISOString()}`),
  )
  for (let i = 0; i < limit && !stop(); i++) {
    const now = new Date().toISOString()
    const [job] = await retryBusy(() =>
      db.all<Claimed>(sql`UPDATE form_deliveries
 SET status='sending',attempt=attempt+1,due=${new Date(Date.now() + 120000).toISOString()},updated_at=${now}
 WHERE id=(SELECT id FROM form_deliveries WHERE status='queued' AND due<=${now}
 ${submission ? sql`AND submission=${submission}` : sql``} ORDER BY due,id LIMIT 1)
 RETURNING id,recipient,message,attempt,due`),
    )
    if (!job) break
    const outcome = await send(payload, job)
    const retry = outcome === 'failed' && job.attempt < 5
    await retryBusy(() =>
      db.run(sql`UPDATE form_deliveries
 SET status=${retry ? 'queued' : outcome},due=${retry ? new Date(Date.now() + 60000 * 2 ** job.attempt).toISOString() : null},
 message=CASE WHEN ${outcome}='delivered' THEN NULL ELSE message END,updated_at=${new Date().toISOString()}
 WHERE id=${job.id} AND status='sending' AND due=${job.due}`),
    )
  }
}

export async function retryFormMail(req: PayloadRequest, id: number, revision: string) {
  if (!req.user || !userHasRole(req.user, trustredRoles.settings))
    throw new APIError('Kein Zugriff.', 403)
  const actor = req.user.id
  const now = new Date().toISOString()
  const rows = await retryBusy(() =>
    req.payload.db.drizzle.all(sql`UPDATE form_deliveries
 SET status='queued',attempt=0,due=${now},updated_at=${now},
 audit=json_insert(coalesce(audit,'[]'),'$[#]',json_object('actor',${actor},'at',${now},'previous',status))
 WHERE id=${id} AND updated_at=${revision} AND message IS NOT NULL AND status IN ('failed','skipped','uncertain')
 AND EXISTS(SELECT 1 FROM users_roles WHERE parent_id=${actor} AND value IN ('super-admin','organization-admin'))
 RETURNING id`),
  )
  if (!rows.length) throw new APIError('Eintrag nicht mehr verfügbar. Bitte neu laden.', 409)
}
