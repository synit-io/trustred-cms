#!/usr/bin/env bash
# Exercise the packaged demo without any host volumes, network or site configuration.
set -euo pipefail
: "${CANDIDATE_IMAGE:?Select the local image under test}"
[[ "$CANDIDATE_IMAGE" =~ ^sha256:[0-9a-f]{64}$ ]] || exit 1
container=$(docker run --pull=never -d --init --network none --no-healthcheck \
  --tmpfs /app/data:uid=1001,gid=1001,mode=0700,size=256m \
  --tmpfs /app/media:uid=1001,gid=1001,mode=0700,size=256m \
  -e DEMO_MODE=true -e TRUSTRED_DISPOSABLE_DEMO=true \
  -e DATABASE_URL=file:/app/data/trustred-course-demo.sqlite \
  -e TRUSTRED_PUBLIC_ORIGIN=http://localhost:3000 \
  "$CANDIDATE_IMAGE" node scripts/demo-server.js)
trap 'docker rm -f "$container" >/dev/null' EXIT

check_demo() {
  docker exec -i "$container" node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'

const origin = 'http://127.0.0.1:3000'
for (let n = 0; n < 90; n++) {
  if (await fetch(origin + '/ready').then(r => r.ok, () => false)) break
  await sleep(1000)
}
const html = await fetch(origin + '/').then(r => r.text())
assert.ok(html.includes('Unsere Kurse') && html.includes('Warteliste'))
const db = new DatabaseSync('./data/trustred-course-demo.sqlite', { readOnly: true })
assert.equal(db.prepare('SELECT count(*) AS n FROM courses').get().n, 3)
assert.equal(db.prepare('SELECT count(*) AS n FROM course_registrations').get().n, 3)
assert.equal(db.prepare('SELECT count(*) AS n FROM events WHERE course_id IS NOT NULL').get().n, 1)
assert.equal(db.prepare('SELECT count(*) AS n FROM course_payments').get().n, 0)
assert.equal(db.prepare('SELECT count(*) AS n FROM course_email_outbox').get().n, 0)
assert.equal(db.prepare("SELECT count(*) AS n FROM users_roles WHERE value IN ('super-admin','organization-admin')").get().n, 0)
db.close()
for (const path of ['data', 'media']) assert.equal(existsSync(path + '/restart-marker'), false)
const login = await fetch(origin + '/manage/auth/login', {
  method: 'POST', body: new URLSearchParams({demo: 'start'}), redirect: 'manual',
})
assert.equal(login.status, 303)
assert.equal(login.headers.get('location'), '/manage')
JS
}

check_demo
docker exec "$container" touch data/restart-marker media/restart-marker
docker restart "$container" >/dev/null
check_demo
