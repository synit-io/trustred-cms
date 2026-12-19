import { createHash } from 'node:crypto'
import { readFileSync, lstatSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { digest, ImportError, readExport, requireImport } from './export-reader'
import { planCourses, type Entry, type Row } from './mapping'

type Operation = 'check' | 'apply' | 'verify'
export type Options = {
  database: string
  site: string
  source: string
  directory: string
  checksum: string
  staff: string
}

const targets = [
  'courses',
  'course_reservations',
  'course_registrations',
  'course_payments',
  'course_activity',
  'course_email_logs',
  'course_email_outbox',
  'course_notifications',
]
const grants = new Map([
  ['viewer', 'course-viewer'],
  ['editor', 'course-viewer'],
  ['approver', 'course-approver'],
  ['admin', 'course-admin'],
  ['super_admin', 'course-admin'],
])

// Provision access separately through CMS. Never write to auth or grant tables.
function staffMap(db: DatabaseSync, entries: Entry[], file: string) {
  const review = JSON.parse(readFileSync(file, 'utf8'))
  requireImport(
    Array.isArray(review) && review.length === entries.length,
    'Review every staff identity',
  )
  const seen = new Set<string>()
  const mapped = new Map<string, number>()
  for (const entry of entries) {
    const user = entry.value as Record<string, unknown>
    const { id, role, active, emailNormalized } = user
    requireImport(
      typeof id === 'string' &&
        typeof role === 'string' &&
        grants.has(role) &&
        typeof emailNormalized === 'string' &&
        !seen.has(emailNormalized),
      'Invalid or duplicate staff identity',
    )
    seen.add(emailNormalized)
    const choice = review.find((item) => item.legacyId === id)
    requireImport(
      choice && choice.role === role && choice.active === active,
      'Unreviewed source role or activation state',
    )
    const matches = db
      .prepare('SELECT id FROM users WHERE lower(trim(email))=?')
      .all(emailNormalized)
    requireImport(matches.length <= 1, 'Ambiguous CMS mailbox')
    if (!active) {
      requireImport(choice.cmsId === null, 'Inactive staff must remain historical actors')
      continue
    }
    const match = matches[0]
    requireImport(
      match && typeof match.id === 'number' && match.id === choice.cmsId,
      'Missing or mismatched CMS staff account',
    )
    const roles = db
      .prepare('SELECT value FROM users_roles WHERE parent_id=?')
      .all(match.id)
      .map((r) => r.value)
    const elevated = roles.some((r) => r === 'super-admin' || r === 'organization-admin')
    requireImport(
      elevated
        ? choice.privileged === true
        : roles.includes(grants.get(role)!) &&
            !roles.some(
              (r) => typeof r === 'string' && r.startsWith('course-') && r !== grants.get(role),
            ),
      'Review existing grants before mapping this account',
    )
    mapped.set(id, match.id)
  }
  return mapped
}

function identifier(name: string) {
  requireImport(/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(name), 'Unexpected database identifier')
  return '"' + name + '"'
}

// Compare the frozen site's content and grants without reading password or session fields.
function baseline(db: DatabaseSync, source: string) {
  const hash = createHash('sha256')
  for (const { name } of db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
    .all()) {
    const table = String(name)
    if (
      !/^(users$|users_roles$|site_settings|pages|_pages_v|posts|_posts_v|forms|form_submissions|media|events|crew|equipment|operations|faqs|warning_presets|course_settings|courses$|course_)/.test(
        table,
      )
    )
      continue
    const columns = db
      .prepare('PRAGMA table_info(' + identifier(table) + ')')
      .all()
      .map((row) => String(row.name))
      .filter((field) => !/(password|token|secret|hash|salt|smtp|session)/i.test(field))
      .map(identifier)
    if (!columns.length) continue
    const filter = targets.includes(table) ? ' WHERE source_id IS NOT ?' : ''
    hash.update(table)
    for (const row of db
      .prepare(
        'SELECT ' + columns.join(',') + ' FROM ' + identifier(table) + filter + ' ORDER BY rowid',
      )
      .iterate(...(filter ? [source] : []))) {
      hash.update(JSON.stringify(row))
    }
  }
  return hash.digest('hex')
}

function makePlan(
  db: DatabaseSync,
  source: string,
  users: Map<string, number>,
  data: ReturnType<typeof readExport>['data'],
  capturedAt: string,
) {
  const slugs = new Set(
    db
      .prepare('SELECT slug FROM courses WHERE source_id IS NOT ?')
      .all(source)
      .map((row) => String(row.slug)),
  )
  const counters = new Map<string, number>()
  const existing = new Map<string, number>()
  for (const table of targets) {
    const name = identifier(table)
    for (const row of db
      .prepare('SELECT id,legacy_id FROM ' + name + ' WHERE source_id=?')
      .iterate(source)) {
      existing.set(table + ':' + row.legacy_id, Number(row.id))
    }
    const max = Number(db.prepare('SELECT max(id) AS n FROM ' + name).get()?.n ?? 0)
    const seq = Number(
      db.prepare('SELECT seq FROM sqlite_sequence WHERE name=?').get(table)?.seq ?? 0,
    )
    counters.set(table, Math.max(max, seq))
  }
  const allocate = (table: string, legacy: string) => {
    const current = existing.get(table + ':' + legacy)
    if (current) return current
    requireImport(counters.has(table), 'Invalid import target')
    const id = counters.get(table)! + 1
    counters.set(table, id)
    return id
  }
  const rows = planCourses(data, source, users, allocate, slugs, capturedAt)
  return { rows, existing: existing.size }
}

function insert(db: DatabaseSync, rows: Row[]) {
  // All identities are assigned before any insert, including forward references.
  db.exec('PRAGMA defer_foreign_keys=ON')
  const statements = new Map<string, ReturnType<DatabaseSync['prepare']>>()
  for (const { table, values } of rows) {
    requireImport(targets.includes(table), 'Unapproved import table')
    const fields = Object.keys(values).map(identifier)
    const sql =
      'INSERT INTO ' +
      identifier(table) +
      ' (' +
      fields.join(',') +
      ') VALUES (' +
      fields.map(() => '?').join(',') +
      ')'
    const statement = statements.get(sql) ?? db.prepare(sql)
    statements.set(sql, statement)
    statement.run(...Object.values(values))
  }
}

// Exercise the target's constraints in memory even when the real connection is read-only.
function preflight(db: DatabaseSync, rows: Row[], source: string) {
  const shadow = new DatabaseSync(':memory:')
  try {
    shadow.exec(
      'BEGIN; CREATE TABLE users(id INTEGER PRIMARY KEY); CREATE TABLE media(id INTEGER PRIMARY KEY)',
    )
    for (const table of ['users', 'media']) {
      const add = shadow.prepare('INSERT INTO ' + table + ' VALUES (?)')
      for (const row of db.prepare('SELECT id FROM ' + table).iterate()) add.run(row.id)
    }
    for (const table of targets) {
      for (const { sql } of db
        .prepare(
          "SELECT sql FROM sqlite_master WHERE tbl_name=? AND type IN ('table','index') AND sql IS NOT NULL ORDER BY type DESC",
        )
        .all(table))
        shadow.exec(String(sql))
      const columns = db.prepare('PRAGMA table_info(' + identifier(table) + ')').all()
      const copy = shadow.prepare(
        'INSERT INTO ' + identifier(table) + ' VALUES (' + columns.map(() => '?').join(',') + ')',
      )
      for (const row of db
        .prepare('SELECT * FROM ' + identifier(table) + ' WHERE source_id IS NOT ?')
        .iterate(source))
        copy.run(...Object.values(row))
    }
    insert(shadow, rows)
    integrity(shadow)
    // Include defaulted and unassigned fields such as payment review ownership.
    return new Map(
      targets.map((table) => [
        table,
        shadow
          .prepare('SELECT * FROM ' + identifier(table) + ' WHERE source_id=? ORDER BY id')
          .all(source),
      ]),
    )
  } finally {
    shadow.close()
  }
}

function integrity(db: DatabaseSync) {
  requireImport(!db.prepare('PRAGMA foreign_key_check').get(), 'Orphaned reference')
  requireImport(
    !db
      .prepare(
        `SELECT 1 FROM course_registrations r LEFT JOIN course_payments p ON p.capture_id=r.payment_capture_id
    WHERE r.payment_capture_id IS NOT NULL AND p.id IS NOT NULL AND p.registration_id IS NOT r.id
    UNION ALL SELECT 1 FROM course_registrations WHERE payment_capture_id IS NOT NULL GROUP BY payment_capture_id HAVING count(*)>1
    UNION ALL SELECT 1 FROM course_payments WHERE capture_id IS NOT NULL GROUP BY capture_id HAVING count(*)>1`,
      )
      .get(),
    'Duplicate or conflicting payment capture',
  )
}

function reconcile(db: DatabaseSync, shadow: ReturnType<typeof preflight>, source: string) {
  const totals: Record<string, number> = {}
  for (const table of targets) {
    const expected = shadow.get(table)!
    const actual = db
      .prepare('SELECT * FROM ' + identifier(table) + ' WHERE source_id=? ORDER BY id')
      .all(source)
    requireImport(actual.length === expected.length, 'Imported count changed in ' + table)
    totals[table] = actual.length
    for (const [index, row] of expected.entries()) {
      requireImport(
        Object.entries(row).every(([key, value]) => actual[index][key] === value),
        'Imported fields changed in ' + table,
      )
    }
  }
  integrity(db)
  return totals
}

export function importCourses(options: Options, operation: Operation) {
  const { database, directory, source, checksum, site, staff } = options
  const { data, counts, capturedAt } = readExport(directory, source, checksum)
  requireImport(
    lstatSync(database).isFile() && process.env.DEMO_MODE?.trim().toLowerCase() !== 'true',
    'Expected a migrated, non-demo SQLite file',
  )
  const db = new DatabaseSync(database, { readOnly: operation !== 'apply' })
  try {
    db.exec(operation === 'apply' ? 'BEGIN IMMEDIATE' : 'BEGIN')
    const sites = db.prepare('SELECT site_name FROM site_settings').all()
    requireImport(
      site.trim() && sites.length === 1 && sites[0].site_name === site,
      'Unexpected target site',
    )
    requireImport(
      !db.prepare("SELECT 1 FROM course_settings WHERE mode IS NOT 'disabled'").get(),
      'Disable Courses before transfer',
    )
    requireImport(
      !db
        .prepare("SELECT 1 FROM course_activity WHERE entity_type='demo' AND action='demo.seed'")
        .get(),
      'Demo target cannot accept imports',
    )
    requireImport(
      !db.prepare("SELECT 1 FROM pages WHERE slug='kurse'").get(),
      'Resolve the catalogue page collision first',
    )
    const journal = db
      .prepare('SELECT * FROM trustred_course_imports WHERE source_id=?')
      .get(source)
    requireImport(
      !journal || journal.manifest_hash === checksum,
      'Different snapshot already imported. Restore the pre-import target.',
    )
    requireImport(operation !== 'verify' || journal, 'No completed import for this source')
    const users = staffMap(db, data.users, staff)
    const { rows, existing } = makePlan(db, source, users, data, capturedAt)
    requireImport(journal || !existing, 'Unjournaled source rows')
    const planHash = digest(JSON.stringify([[...users], rows]))
    const targetHash = baseline(db, source)
    requireImport(
      !journal ||
        (journal.plan_hash === planHash &&
          journal.target_hash === targetHash &&
          journal.staff_map === JSON.stringify([...users])),
      'Import plan or frozen CMS baseline changed',
    )
    const shadow = preflight(db, rows, source)
    const apply = operation === 'apply' && !journal
    if (apply) {
      insert(db, rows)
      requireImport(baseline(db, source) === targetHash, 'Unexpected CMS change')
      db.prepare('INSERT INTO trustred_course_imports VALUES (?,?,?,?,?,?)').run(
        source,
        checksum,
        planHash,
        targetHash,
        JSON.stringify([...users]),
        new Date().toISOString(),
      )
    }
    const verified = journal || apply ? reconcile(db, shadow, source) : null
    db.exec('COMMIT')
    return {
      operation,
      counts,
      staffMapped: users.size,
      historicalStaff: data.users.length - users.size,
      planned: rows.length,
      inserted: apply ? rows.length : 0,
      verified,
    }
  } catch (error) {
    if (error instanceof ImportError) throw error
    throw new ImportError(
      'Invalid data, identity conflict or unavailable schema. No changes committed.',
    )
  } finally {
    db.close()
  }
}
