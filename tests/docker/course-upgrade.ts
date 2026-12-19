// Feed this file on stdin to a network-isolated release image. Use only a
// disposable volume, with each phase starting from a stopped, cloned backup.
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'

const phase = process.env.REHEARSAL
const path = './data/upgrade-fixture.db'
const file = './media/upgrade-fixture.jpg'
const source = './public/demo-seed-images/fire-station-hero.jpg'
const origin = 'http://127.0.0.1:3000'
assert.equal(process.env.DATABASE_URL, 'file:' + path)
assert.equal(process.env.TRUSTRED_PUBLIC_ORIGIN, origin)
assert.ok(phase === 'baseline' || phase === 'upgrade' || phase === 'restore')
assert.equal(existsSync(path), phase !== 'baseline')
assert.equal(existsSync(file), phase !== 'baseline')
if (phase !== 'baseline') {
  const prior = new DatabaseSync(path, { readOnly: true })
  assert.equal(prior.prepare('SELECT question FROM faqs').get()?.question, 'Upgrade fixture')
  prior.close()
}
execFileSync(process.execPath, ['scripts/run-migrations.js'], { stdio: 'inherit' })
const db = new DatabaseSync(path)
if (phase === 'baseline') {
  db.exec(`INSERT INTO users(display_name,email) VALUES('Fixture','fixture@example.test');
    INSERT INTO users_roles("order",parent_id,value) VALUES(1,1,'editor');
    INSERT INTO media(alt,filename,mime_type) VALUES('Fixture','upgrade-fixture.jpg','image/jpeg');
    INSERT INTO faqs(question,answer) VALUES('Upgrade fixture','Preserved');`)
  writeFileSync(file, readFileSync(source), { flag: 'wx' })
}
assert.equal(db.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok')
assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
assert.equal(
  db.prepare('SELECT name FROM payload_migrations ORDER BY id DESC LIMIT 1').get()?.name,
  phase === 'upgrade'
    ? '20261219_160000_stabilization'
    : '20261205_143000_complete_form_and_post_schema',
)
assert.equal(
  db.prepare('SELECT value FROM users_roles JOIN users ON parent_id=users.id').get()?.value,
  'editor',
)
assert.equal(db.prepare('SELECT filename FROM media').get()?.filename, 'upgrade-fixture.jpg')
assert.deepEqual(readFileSync(file), readFileSync(source))
if (phase === 'upgrade')
  assert.equal(db.prepare('SELECT count(*) n FROM course_settings').get()?.n, 0)
db.close()

const web = spawn(process.execPath, ['server.js'], {
  env: { ...process.env, HOSTNAME: '127.0.0.1' },
  stdio: 'inherit',
})
try {
  for (let i = 0; i < 120; i++) {
    assert.equal(web.exitCode, null)
    if (
      await fetch(origin + '/ready').then(
        (r) => r.ok,
        () => false,
      )
    )
      break
    await sleep(250)
  }
  for (const route of ['/health', '/ready', '/manage/login', '/faq']) {
    const response = await fetch(origin + route, { redirect: 'manual' })
    assert.equal(response.status, 200, route)
    if (route === '/faq') assert.match(await response.text(), /Upgrade fixture/)
  }
  assert.equal((await fetch(origin + '/api/faqs/1')).status, 200)
  assert.ok([401, 403].includes((await fetch(origin + '/api/users')).status))
  const catalogue = await fetch(origin + '/kurse')
  // Older Next.js builds may start streaming before resolving the catch-all.
  if (catalogue.status === 200) {
    assert.match(await catalogue.text(), /NEXT_HTTP_ERROR_FALLBACK;404/)
  } else assert.equal(catalogue.status, 404)
  console.log(
    phase,
    'verified content, media, role, access, public routes, disabled Courses and health',
  )
} finally {
  if (web.exitCode === null) {
    const stopped = once(web, 'exit')
    web.kill('SIGTERM')
    await stopped
  }
}
