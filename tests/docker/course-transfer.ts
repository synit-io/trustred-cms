import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

const database = './data/transfer.db'
assert.equal(process.env.DATABASE_URL, 'file:' + database)
const db = new DatabaseSync(database)
db.exec(`INSERT INTO site_settings(site_name) VALUES('Synthetic');
  INSERT INTO users(display_name,email) VALUES('Existing','staff@example.test');
  INSERT INTO users_roles("order",parent_id,value) VALUES(1,1,'course-viewer');
  INSERT INTO course_settings(mode) VALUES('disabled');`)
db.close()
writeFileSync(
  'staff.json',
  JSON.stringify([{ legacyId: 'staff', active: true, role: 'viewer', cmsId: 1 }]),
  { flag: 'wx' },
)
const checksum = createHash('sha256').update(readFileSync('export/manifest.json')).digest('hex')
function run(action: 'import' | 'verify', apply = false) {
  const result = execFileSync(
    process.execPath,
    [
      'scripts/' + action + '-courses.js',
      '--database',
      database,
      '--site',
      'Synthetic',
      '--source',
      'synthetic',
      '--directory',
      'export',
      '--staff',
      'staff.json',
      '--checksum',
      checksum,
      ...(apply ? ['--apply'] : []),
    ],
    { encoding: 'utf8' },
  )
  return JSON.parse(result)
}
const plan = run('import')
assert.equal(plan.inserted, 0)
assert.equal(plan.planned, 15)
const applied = run('import', true)
assert.equal(applied.inserted, plan.planned)
const verified = run('verify')
assert.equal(verified.staffMapped, 1)
assert.equal(verified.verified.course_registrations, 2)
assert.equal(verified.verified.course_payments, 1)
const repeat = run('import', true)
assert.equal(repeat.inserted, 0)
assert.deepEqual(repeat.verified, verified.verified)
console.log(
  JSON.stringify({
    checksum,
    inserted: applied.inserted,
    repeat: repeat.inserted,
    verified: verified.verified,
  }),
)
