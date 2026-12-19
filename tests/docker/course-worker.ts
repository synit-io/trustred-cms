import { createHash } from 'node:crypto'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync, backup } from 'node:sqlite'
import { createServer } from 'node:net'
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import assert from 'node:assert/strict'
// Run through the image entrypoint on an isolated network with no mounted data.
assert.equal(process.env.DATABASE_URL, 'file:./data/worker-smoke.db')
assert.equal(existsSync('./data/worker-smoke.db'), false)
const run = promisify(execFile)
const check = () => run(process.execPath, ['scripts/course-health.js'])
await assert.rejects(check())
assert.equal(existsSync('./data/worker-smoke.db'), false)
for (const tool of ['import-courses', 'verify-courses']) {
  await assert.rejects(run(process.execPath, ['scripts/' + tool + '.js']), /Required flags/)
}
const migrate = () => run(process.execPath, ['scripts/run-migrations.js'], { timeout: 60000 })
await migrate()
await migrate()

// Exercise a real offline transfer without enabling the application or mail.
async function transfer() {
  const root = mkdtempSync(join(tmpdir(), 'course-transfer-'))
  const database = join(root, 'isolated.db')
  const directory = join(root, 'snapshot')
  const staff = join(root, 'review.json')
  try {
    const original = new DatabaseSync('./data/worker-smoke.db', { readOnly: true })
    try {
      await backup(original, database)
    } finally {
      original.close()
    }
    const db = new DatabaseSync(database)
    try {
      db.exec("INSERT INTO site_settings(site_name) VALUES('Synthetic')")
      mkdirSync(directory)
      const createdAt = new Date().toISOString()
      const course = {
        id: 'demo',
        createdAt,
        startsAt: '2099-01-01T10:00:00Z',
        endsAt: '2099-01-01T12:00:00Z',
        title: 'Test',
        location: 'Berlin',
        description: 'Test',
        capacity: 1,
        waitingListEnabled: false,
        status: 'active',
      }
      const body =
        JSON.stringify({ key: ['courses', 'demo'], value: course, versionstamp: '0'.repeat(20) }) +
        '\n'
      const hash = (text: string) => createHash('sha256').update(text).digest('hex')
      const manifest = JSON.stringify({
        version: 1,
        sourceId: 'snapshot',
        capturedAt: createdAt,
        revision: 'v1',
        consistency: 'backup',
        families: [
          {
            family: 'courses',
            disposition: 'authoritative',
            count: 1,
            bytes: Buffer.byteLength(body),
            sha256: hash(body),
          },
        ],
      })
      writeFileSync(join(directory, 'courses.jsonl'), body)
      writeFileSync(join(directory, 'manifest.json'), manifest)
      writeFileSync(staff, '[]')
      const args = [
        '--directory',
        directory,
        '--site',
        'Synthetic',
        '--database',
        database,
        '--staff',
        staff,
        '--source',
        'snapshot',
        '--checksum',
        hash(manifest),
      ]
      const command = async (tool: string, ...flags: string[]) =>
        JSON.parse(
          (await run(process.execPath, ['scripts/' + tool + '-courses.js', ...args, ...flags]))
            .stdout,
        )
      assert.equal((await command('import')).inserted, 0)
      assert.equal((await command('import', '--apply')).inserted, 1)
      assert.equal((await command('import', '--apply')).inserted, 0)
      assert.equal((await command('verify')).verified.courses, 1)
      console.log('Offline import and verification passed')
    } finally {
      db.close()
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
await transfer()

async function stop(child: ChildProcess, expectedExit = 0) {
  assert.equal(child.exitCode, null)
  const exit = once(child, 'exit')
  child.kill('SIGTERM')
  const timer = setTimeout(() => child.kill('SIGKILL'), 15000)
  try {
    assert.deepEqual(await exit, [expectedExit, null])
  } finally {
    clearTimeout(timer)
  }
}

async function waitFor(child: ChildProcess, ready: () => Promise<boolean>) {
  for (let i = 0; i < 300; i++) {
    assert.equal(child.exitCode, null)
    if (await ready()) return
    await sleep(100)
  }
  assert.fail('Timed out waiting for service')
}

async function verifyWebsite(enabled: boolean) {
  if (!existsSync('server.js')) return
  const web = spawn('./docker-entrypoint.sh', ['node', 'server.js'], {
    env: {
      ...process.env,
      HOSTNAME: '127.0.0.1',
      TRUSTRED_RUN_MIGRATIONS: enabled ? 'true' : 'false',
    },
    stdio: 'inherit',
  })
  try {
    await waitFor(web, async () =>
      fetch('http://127.0.0.1:3000/ready').then(
        (r) => r.ok,
        () => false,
      ),
    )
    const page = await fetch('http://127.0.0.1:3000' + (enabled ? '/kurse' : '/setup'))
    assert.ok(page.ok)
    if (enabled) assert.match(await page.text(), /href="\/kurse\/test"/)
    else assert.doesNotMatch(await page.text(), /href="\/kurse"/)
  } finally {
    await stop(web, 143) // Next exits with 128 + SIGTERM after shutdown.
  }
}

await verifyWebsite(false)
const db = new DatabaseSync('./data/worker-smoke.db')

const cycle = () =>
  promisify(execFile)(process.execPath, ['scripts/course-worker.js', '--once'], { timeout: 60000 })
const one = (sql: string) => {
  const row = db.prepare(sql).get()
  assert.ok(row)
  return row
}
let messages = 0
const server = createServer((socket) => {
  socket.write('220 smtp.test ESMTP\r\n')
  let buffer = '',
    data = false
  socket.on('data', (chunk) => {
    buffer += chunk.toString()
    while (buffer.includes('\r\n')) {
      const i = buffer.indexOf('\r\n'),
        line = buffer.slice(0, i)
      buffer = buffer.slice(i + 2)
      if (data) {
        if (line !== '.') continue
        messages++
        data = false
      } else if (line === 'DATA') {
        data = true
        socket.write('354 go\r\n')
        continue
      } else if (line === 'QUIT') {
        socket.end('221 bye\r\n')
        return
      }
      socket.write('250 OK\r\n')
    }
  })
})
try {
  await cycle()
  await check()
  assert.equal(one('SELECT COUNT(*) AS n FROM course_settings').n, 0)
  console.log('Disabled worker verified')
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  assert.equal(one('SELECT COUNT(*) AS n FROM site_settings').n, 0)
  db.exec(`
 INSERT INTO site_settings (smtp_enabled,smtp_host,smtp_port,smtp_from_email,smtp_ignore_t_l_s) VALUES(1,'127.0.0.1',${address.port},'staff@example.test',1);
 INSERT INTO form_deliveries(submission,recipient,message,status,attempt,due)
 VALUES(1,'form@example.test','{"subject":"Retry","html":"Test","replyTo":"sender@example.test"}','queued',1,'2000-01-01T00:00:00Z');`)
  await assert.rejects(check(), /forms/)
  await cycle()
  await check()
  await cycle()
  assert.equal(messages, 1)
  assert.equal(one('SELECT COUNT(*) AS n FROM course_settings').n, 0)
  assert.equal(
    one(
      "SELECT COUNT(*) AS n FROM form_deliveries WHERE status='delivered' AND attempt=2 AND message IS NULL",
    ).n,
    1,
  )
  console.log('Form retry delivered once with Courses disabled')
  messages = 0
  db.exec(`
 INSERT INTO course_settings (mode) VALUES ('paused');
 INSERT INTO courses (title,slug,description,location,starts_at,ends_at,capacity,status) VALUES ('test','test','test','test','2099-01-01T10:00:00Z','2099-01-01T14:00:00Z',1,'active');
 INSERT INTO course_reservations (course_id,fingerprint) VALUES(1,'test');
 INSERT INTO course_registrations (course_id,reservation_id,first_name,last_name,street,house_number,postal_code,city,email,submitted_at,double_opt_in_requested_at,status) VALUES(1,1,'test','test','test','1','12345','test','user@example.test','2026-01-01T10:00:00Z','2026-01-01T10:00:00Z','approved');
 INSERT INTO course_email_outbox (registration_id,event_key,template_key,recipient_email,subject,text,status,lease_owner,lease_expires_at) VALUES(1,'test','approved','user@example.test','Test','Test','queued','dead','2000-01-01T00:00:00Z');`)
  await verifyWebsite(true)
  await assert.rejects(check(), /heartbeat/)
  const owner = new DatabaseSync('./data/worker-smoke.db.worker.sqlite')
  try {
    owner.exec('BEGIN IMMEDIATE')
    const skipped = await cycle()
    assert.match(skipped.stdout, /Another worker owns the current cycle/)
    assert.equal(messages, 0)
    await assert.rejects(check(), /heartbeat/)
  } finally {
    owner.close()
  }
  await Promise.all([cycle(), cycle()])
  // The cycle owner advances every regular checkpoint to its start time.
  // Show only synthetic job timestamps if concurrent updates lose a checkpoint.
  const checkpoints = one(`SELECT worker_heartbeat_at,worker_payments_at,
    worker_notifications_at,worker_drain_at FROM course_settings`)
  assert.ok(checkpoints.worker_heartbeat_at)
  for (const [task, value] of Object.entries(checkpoints)) {
    assert.equal(value, checkpoints.worker_heartbeat_at, task)
  }
  await check()
  assert.equal(messages, 1)
  assert.equal(
    one("SELECT count(*) AS n FROM course_email_outbox WHERE status='sent' AND text IS NULL").n,
    1,
  )
  assert.equal(one("SELECT count(*) AS n FROM course_email_logs WHERE delivery_status='sent'").n, 1)
  assert.ok(one('SELECT worker_heartbeat_at FROM course_settings').worker_heartbeat_at)
  db.exec("UPDATE course_settings SET worker_reminders_at='2999-01-01T07:00:00Z'")
  await assert.rejects(check(), /reminders/)
  db.exec('UPDATE course_settings SET worker_reminders_at=NULL')
  await cycle()
  await check()
  assert.equal(messages, 1)

  db.exec("UPDATE course_settings SET worker_heartbeat_at='2000-01-01T00:00:00Z'")
  await assert.rejects(check(), /heartbeat/)
  const worker = spawn(process.execPath, ['scripts/course-worker.js'], { stdio: 'inherit' })
  try {
    await waitFor(worker, async () =>
      check().then(
        () => true,
        () => false,
      ),
    )
  } finally {
    await stop(worker)
  }
  await new Promise<void>((resolve) => server.close(() => resolve()))
  db.exec(`INSERT INTO course_email_outbox
    (registration_id,event_key,template_key,recipient_email,subject,text,status)
    VALUES(1,'offline','approved','user@example.test','Test','Test','queued')`)
  await cycle()
  await assert.rejects(check(), /mail/)
  assert.equal(
    one("SELECT attempt FROM course_email_outbox WHERE event_key='offline' AND status='queued'")
      .attempt,
    1,
  )
  assert.equal(messages, 1)
  console.log(
    'SMTP accepted once, expired owner recovered, delivery history, body cleanup and restart verified',
  )
} finally {
  server.close()
  db.close()
}
