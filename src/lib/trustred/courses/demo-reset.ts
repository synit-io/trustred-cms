import { createClient, type Transaction } from '@libsql/client'
import { existsSync } from 'node:fs'
import { demoDatabase, isDisposableDemo } from './demo'
import { registrationFingerprint } from './registration'

type Command = 'seed' | 'add' | 'reset' | 'scheduled'
const tables = [
  'course_email_outbox',
  'course_email_logs',
  'course_confirmations',
  'course_notifications',
  'course_registrations',
  'course_reservations',
  'course_activity',
  'courses',
]

// The worker checks once per cycle and catches up after a missed slot.
function latestReset(now: Date) {
  const match = /^(\d{1,2}) (\d{1,2}|\*) \* \* \*$/.exec(
    process.env.DEMO_MODE_RESET_CRON ?? '0 * * * *',
  )
  if (!match || Number(match[1]) > 59 || Number(match[2]) > 23)
    throw new Error('Expected hourly or daily UTC demo schedule.')
  const slot = new Date(now)
  const hourly = match[2] === '*'
  slot.setUTCHours(hourly ? now.getUTCHours() : Number(match[2]), Number(match[1]), 0, 0)
  if (slot > now) slot.setUTCHours(slot.getUTCHours() - (hourly ? 1 : 24))
  return slot.toISOString()
}

async function seed(tx: Transaction, now: Date) {
  const examples = [
    { title: 'Erste Hilfe', slug: 'erste-hilfe', paid: false, full: false },
    { title: 'Rettung', slug: 'rettung', paid: true, full: false },
  ]
  if (isDisposableDemo())
    examples.push({ title: 'Atemschutz', slug: 'atemschutz', paid: false, full: true })
  for (const [index, { title, slug, paid, full }] of examples.entries()) {
    const start = now.getTime() + (index + 1) * 7 * 86400000
    const result = await tx.execute({
      sql: `INSERT INTO courses (title,slug,description,location,starts_at,ends_at,capacity,waiting_list_enabled,pricing_type,fee_amount_cents,fee_currency,status)
      VALUES (?,?,'Nur für Übungen','Musterstadt',?,?,?,1,?,?,?,'active') RETURNING id`,
      args: [
        'Demo · ' + title,
        'demo-' + (isDisposableDemo() ? slug : crypto.randomUUID()),
        new Date(start).toISOString(),
        new Date(start + 7200000).toISOString(),
        full ? 1 : 12,
        paid ? 'paid' : 'free',
        paid ? 2500 : null,
        paid ? 'EUR' : null,
      ],
    })
    const id = Number(result.rows[0].id)
    const input = {
      firstName: 'Erika',
      lastName: 'Muster',
      email: 'kurs-' + id + '@example.test',
      street: 'Testweg',
      houseNumber: '1',
      postalCode: '10115',
      city: 'Musterstadt',
      consentAccepted: true,
    }
    const reservation = await tx.execute({
      sql: 'INSERT INTO course_reservations(course_id,fingerprint) VALUES (?,?) RETURNING id',
      args: [id, registrationFingerprint(id, input)],
    })
    const at = now.toISOString()
    await tx.execute({
      sql: `INSERT INTO course_registrations(course_id,reservation_id,first_name,last_name,email,street,house_number,postal_code,city,consent_accepted,submitted_at,double_opt_in_requested_at,double_opt_in_confirmed_at,status,payment_status,payment_provider,payment_amount_cents,payment_currency,payment_paid_at)
      VALUES(?,?,?,?,?,?,?,?,?,1,?,?,?,?,?,?,?,?,?)`,
      args: [
        id,
        reservation.rows[0].id,
        input.firstName,
        input.lastName,
        input.email,
        input.street,
        input.houseNumber,
        input.postalCode,
        input.city,
        at,
        at,
        at,
        full ? 'approved' : 'pending_review',
        paid ? 'paid' : 'not_required',
        paid ? 'demo' : null,
        paid ? 2500 : null,
        paid ? 'EUR' : null,
        paid ? at : null,
      ],
    })
  }
}

export async function maintainDemo(command: Command, now = new Date()) {
  if (isDisposableDemo() && command !== 'seed')
    throw new Error('Restart the disposable demo instead.')
  const url = demoDatabase()
  if (!existsSync(url.slice(5))) throw new Error('Migrate the empty demo database first.')
  const client = createClient({ url })
  try {
    const tx = await client.transaction('write')
    try {
      // Only a pristine database may be marked. A renamed database alone is never sufficient.
      const last = (
        await tx.execute(
          "SELECT occurred_at FROM course_activity WHERE action='demo.seed' AND entity_type='demo' LIMIT 1",
        )
      ).rows[0]
      if (!last) {
        if (command !== 'seed') throw new Error('Unmarked demo database.')
        for (const table of [...tables, 'users', 'pages', 'events', 'media', 'course_settings']) {
          if ((await tx.execute('SELECT 1 FROM ' + table + ' LIMIT 1')).rows.length)
            throw new Error('Demo requires an empty database.')
        }
      } else if (
        command === 'seed' ||
        (command === 'scheduled' && String(last.occurred_at) >= latestReset(now))
      )
        return false

      if (
        (
          await tx.execute(`SELECT 1 FROM course_payments
        UNION ALL SELECT 1 FROM users WHERE lower(email) NOT LIKE '%@example.test'
        UNION ALL SELECT 1 FROM events WHERE course_id IS NOT NULL
        UNION ALL SELECT 1 FROM course_registrations WHERE lower(email) NOT LIKE '%@example.test' OR payment_provider='paypal'
        LIMIT 1`)
        ).rows.length
      )
        throw new Error('Unsafe course demo data.')
      for (const table of tables) {
        if (
          (await tx.execute('SELECT 1 FROM ' + table + ' WHERE source_id IS NOT NULL LIMIT 1')).rows
            .length
        )
          throw new Error('Imported data in demo database.')
      }
      if (command !== 'add') {
        if (last) for (const table of tables) await tx.execute('DELETE FROM ' + table)
        else await tx.execute("INSERT INTO course_settings(mode,payments_enabled) VALUES('open',1)")
        await tx.execute({
          sql: "INSERT INTO course_activity(entity_type,entity_id,action,occurred_at) VALUES('demo','1','demo.seed',?)",
          args: [now.toISOString()],
        })
      }
      await seed(tx, now)
      await tx.commit()
      return true
    } finally {
      tx.close()
    }
  } finally {
    client.close()
  }
}
