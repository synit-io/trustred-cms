// @vitest-environment node
import { cp, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'

const run = (script: string, db: string) =>
  promisify(execFile)(process.execPath, ['--import=tsx/esm', 'scripts/' + script + '.ts'], {
    env: { ...process.env, DATABASE_URL: 'file:' + db, NODE_ENV: 'test' },
  })

it('restores a WAL snapshot after SQLite rejects a write for lack of space', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'trustred-recovery-'))
  const source = join(dir, 'source.db')
  const snapshot = join(dir, 'snapshot.db')
  const target = join(dir, 'restored.db')
  try {
    await expect(run('course-health', source)).rejects.toThrow(/database/)
    await run('run-migrations', source)
    await run('course-health', source)
    const db = new DatabaseSync(source)
    try {
      db.exec(`PRAGMA journal_mode=WAL;
        INSERT INTO faqs(question,answer) VALUES('Existing','Preserve');
        INSERT INTO course_settings(mode) VALUES ('disabled');
        INSERT INTO courses(title, slug, description, location, starts_at, ends_at, capacity)
        VALUES ('Saved','saved','Description','Here','2099-01-01','2099-01-02',1)`)
      await backup(db, snapshot)
      // Use SQLite's own page limit. Never consume space on the host volume.
      db.exec('PRAGMA max_page_count=1')
      expect(() =>
        db.exec(`BEGIN IMMEDIATE;
        UPDATE courses SET title='Lost';
        UPDATE courses SET description=zeroblob(1048576);
        COMMIT`),
      ).toThrow(/full/i)
      if (db.isTransaction) db.exec('ROLLBACK')
      expect(db.prepare('SELECT title FROM courses').get()?.title).toBe('Saved')
    } finally {
      db.close()
    }

    const saved = new DatabaseSync(snapshot, { readOnly: true })
    try {
      await backup(saved, target)
    } finally {
      saved.close()
    }
    await run('run-migrations', target)
    await run('course-health', target)
    const restored = new DatabaseSync(target, { readOnly: true })
    try {
      expect(restored.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok')
      expect(restored.prepare('PRAGMA foreign_key_check').all()).toEqual([])
      expect(restored.prepare('SELECT answer FROM faqs').get()?.answer).toBe('Preserve')
      expect(restored.prepare('SELECT title FROM courses').get()?.title).toBe('Saved')
      expect(restored.prepare('SELECT mode FROM course_settings').get()?.mode).toBe('disabled')
    } finally {
      restored.close()
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}, 60000)

it('restores a frozen CMS and its media in isolation and reconciles retained writes after switch', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'trustred-switch-'))
  const media = join(dir, 'media')
  const filename = 'training-evening.jpg'
  const original = join('public', 'demo-seed-images', filename)
  const source = join(dir, 'cms.db')
  const snapshot = join(dir, 'frozen.db')
  const target = join(dir, 'isolated.db')
  try {
    await run('run-migrations', source)
    await mkdir(media)
    await cp(original, join(media, filename))
    const live = new DatabaseSync(source)
    try {
      live.exec(`PRAGMA journal_mode=WAL;
        INSERT INTO users(display_name,email) VALUES('Existing','staff@example.test');
        INSERT INTO users_roles("order",parent_id,value) VALUES(1,1,'editor');
        INSERT INTO forms(title) VALUES('Contact');
        INSERT INTO form_submissions(form_id) VALUES(1);
        INSERT INTO form_submissions_submission_data(_order,_parent_id,id,field,value)
          VALUES(1,1,'first','message','Before');
        INSERT INTO media(alt,filename) VALUES('Training','training-evening.jpg');
        INSERT INTO site_settings(site_name,theme_logo_id) VALUES('Existing site',1);
        INSERT INTO posts(title,slug,featured_image_id) VALUES('Existing post','existing',1);
        INSERT INTO course_settings(mode) VALUES('disabled')`)
      await backup(live, snapshot)
      await cp(media, join(dir, 'frozen-media'), { recursive: true })

      // This fixture retains writes from a single connection. A real recovery
      // must also account for other writers, provider actions and file changes.
      const writes = live.createSession()
      live.exec(`BEGIN IMMEDIATE;
        INSERT INTO courses(title, slug, description, location, starts_at, ends_at, capacity)
          VALUES ('Training','training','Test','Here','2099-01-01','2099-01-02',1);
        UPDATE course_settings SET mode='open';
        UPDATE posts SET title='Edited after switch';
        INSERT INTO course_reservations(course_id,fingerprint) VALUES(1,'synthetic');
        INSERT INTO course_registrations(course_id,reservation_id,first_name,last_name,street,house_number,
          postal_code,city,email,consent_accepted,submitted_at,double_opt_in_requested_at,double_opt_in_confirmed_at,status)
          VALUES(1,1,'Erika','Test','Testweg','1','12345','Berlin','new@example.test',1,
            '2027-01-01T10:00:00Z','2027-01-01T10:00:00Z','2027-01-01T10:03:00Z','pending_review');
        INSERT INTO course_email_outbox(registration_id,event_key,template_key,status)
          VALUES(1,'registration:1:registration_received','registration_received','sent');
        UPDATE course_settings SET mode='paused';
        COMMIT`)
      const retained = writes.changeset()
      writes.close()
      const saved = new DatabaseSync(snapshot, { readOnly: true })
      try {
        await backup(saved, target)
      } finally {
        saved.close()
      }
      await cp(join(dir, 'frozen-media'), join(dir, 'isolated-media'), { recursive: true })
      await run('course-health', target)
      const restored = new DatabaseSync(target)
      try {
        expect(restored.prepare('SELECT mode FROM course_settings').get()?.mode).toBe('disabled')
        expect(restored.prepare('SELECT id FROM courses').all()).toEqual([])
        expect(restored.prepare('SELECT title FROM posts').get()?.title).toBe('Existing post')
        expect(
          restored
            .prepare(`SELECT u.email,r.value FROM users u JOIN users_roles r ON u.id=r.parent_id`)
            .all(),
        ).toEqual([{ email: 'staff@example.test', value: 'editor' }])
        expect(
          restored
            .prepare(
              `SELECT f.title,d.value FROM forms f JOIN form_submissions s ON f.id=s.form_id
          JOIN form_submissions_submission_data d ON d._parent_id=s.id`,
            )
            .all(),
        ).toEqual([{ title: 'Contact', value: 'Before' }])
        const image = restored
          .prepare(
            `SELECT m.filename FROM site_settings s JOIN media m ON m.id=s.theme_logo_id
          JOIN posts p ON p.featured_image_id=m.id WHERE s.site_name='Existing site'`,
          )
          .get()
        expect(image?.filename).toBe(filename)
        expect(
          (await readFile(join(dir, 'isolated-media', filename))).equals(await readFile(original)),
        ).toBe(true)

        expect(restored.applyChangeset(retained)).toBe(true)
        expect(restored.prepare('SELECT title FROM posts').get()?.title).toBe('Edited after switch')
        expect(restored.prepare('SELECT mode FROM course_settings').get()?.mode).toBe('paused')
        expect(
          restored
            .prepare(
              `SELECT r.email,o.event_key,o.status FROM course_registrations r
          JOIN course_email_outbox o ON r.id=o.registration_id`,
            )
            .all(),
        ).toEqual([
          {
            email: 'new@example.test',
            event_key: 'registration:1:registration_received',
            status: 'sent',
          },
        ])
        expect(restored.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok')
        expect(restored.prepare('PRAGMA foreign_key_check').all()).toEqual([])
      } finally {
        restored.close()
      }
    } finally {
      live.close()
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}, 60000)
