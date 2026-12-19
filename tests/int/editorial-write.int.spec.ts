// @vitest-environment node
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createLexicalTextContent } from '@/lib/trustred/lexical'
import { sql } from '@payloadcms/db-sqlite'
import * as editorial from '@/lib/trustred/editorial'
import { searchRelationships } from '@/lib/trustred/relationship-search'
import { getPayload, ValidationError } from 'payload'
import sharp from 'sharp'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

import { editorialWrite, requireDeleteConfirmation } from '@/lib/trustred/editorial-write'
import { getMediaUsage } from '@/lib/trustred/media-usage'
import { saveCollectionDoc } from '@/lib/trustred/editorial'
import { formatManageDateTime } from '@/lib/trustred/manage-format'
import config from '@/payload.config'

const payload = await getPayload({ config: await config })
const user = await payload.create({
  collection: 'users',
  context: { trustedUserProvisioning: true },
  data: {
    displayName: 'Redaktion',
    email: 'edit@example.test',
    password: crypto.randomUUID(),
    roles: ['super-admin'],
  },
})
const directory = await mkdtemp(join(tmpdir(), 'editorial-test-'))
const upload = payload.collections.media.config.upload
if (!upload) throw new Error('Missing local media configuration')
const original = upload.staticDir
beforeAll(() => {
  upload.staticDir = directory
})
afterAll(async () => {
  upload.staticDir = original
  await rm(directory, { force: true, recursive: true })
})

it('rejects stale changes and refuses missing or mismatched confirmation', async () => {
  const doc = await payload.create({
    collection: 'faqs',
    data: { question: 'Test', answer: 'Original' },
  })
  const target = { collection: 'faqs' as const, id: doc.id, revision: doc.updatedAt }
  const change = (answer: string) =>
    editorialWrite(payload, user, target, (req) =>
      payload.update({
        collection: 'faqs',
        id: doc.id,
        data: { answer },
        req,
        user,
        overrideAccess: false,
      }),
    )
  await change('First')
  await expect(change('Second')).rejects.toMatchObject({ status: 409 })
  expect((await payload.findByID({ collection: 'faqs', id: doc.id })).answer).toBe('First')
  const data = new FormData()
  expect(() => requireDeleteConfirmation(data, doc.id)).toThrow()
  data.set('confirmDelete', String(doc.id + 1))
  expect(() => requireDeleteConfirmation(data, doc.id)).toThrow()
  data.set('confirmDelete', String(doc.id))
  expect(() => requireDeleteConfirmation(data, doc.id)).not.toThrow()
})

it('rolls back both database rows and files when the parent fails', async () => {
  const bytes = await sharp({ create: { width: 100, height: 100, channels: 3, background: 'red' } })
    .png()
    .toBuffer()
  const data = new FormData()
  data.set(
    'heroImageUpload',
    new File([new Uint8Array(bytes)], 'example.png', { type: 'image/png' }),
  )
  data.set('compartments.count', '1')
  data.set('compartments.0.code', 'test')
  data.set('compartments.0.title', 'test')
  data.set(
    'compartments.0.imageUpload',
    new File([new Uint8Array(bytes)], 'example.png', { type: 'image/png' }),
  )
  data.set('name', 'Fixture')
  data.set('slug', 'fixture-retry')
  data.set('summary', 'Fixture')
  let count = 0
  await expect(
    editorialWrite(
      payload,
      user,
      { collection: 'equipment', id: null, revision: null },
      async (req) => {
        try {
          await saveCollectionDoc(payload, user, 'equipment', 'new', data, req)
          throw new Error('transaction rollback')
        } finally {
          count = Number(req.context.inlineUploadCount)
        }
      },
    ),
  ).rejects.toThrow()
  expect(count).toBe(2)
  expect((await payload.count({ collection: 'media' })).totalDocs).toBe(0)
  expect(await readdir(directory)).toEqual([])
})

it('uses the Berlin date at midnight and across clock changes', () => {
  expect(formatManageDateTime('2026-03-29T01:15:00Z')).toContain('03:15')
  expect(formatManageDateTime('2026-10-25T01:15:00Z')).toContain('02:15')
  expect(formatManageDateTime('2026-05-01T22:30:00Z')).toContain('02.05.2026')
})

it('checks form and global revisions in the same transaction', async () => {
  const form = await payload.create({
    collection: 'forms',
    data: {
      title: 'Original',
      confirmationMessage: createLexicalTextContent('Thanks'),
      fields: [],
    },
  })
  const target = { collection: 'forms' as const, id: form.id, revision: form.updatedAt }
  await editorialWrite(payload, user, target, (req) =>
    payload.update({
      collection: 'forms',
      id: form.id,
      data: { title: 'First' },
      req,
      user,
      overrideAccess: false,
    }),
  )
  await expect(editorialWrite(payload, user, target, async () => null)).rejects.toMatchObject({
    status: 409,
  })
  const settings = await payload.findGlobal({ slug: 'site-settings' })
  const globalTarget = {
    collection: 'site-settings' as const,
    id: settings.id,
    revision: settings.updatedAt,
  }
  await editorialWrite(payload, user, globalTarget, (req) =>
    payload.updateGlobal({
      slug: 'site-settings',
      data: { siteName: 'First' },
      req,
      user,
      overrideAccess: false,
    }),
  )
  await expect(editorialWrite(payload, user, globalTarget, async () => null)).rejects.toMatchObject(
    { status: 409 },
  )
})

it('counts all documents and never exposes a private course to the media editor', async () => {
  const data = await sharp({ create: { width: 10, height: 10, channels: 3, background: 'blue' } })
    .png()
    .toBuffer()
  const image = await payload.create({
    collection: 'media',
    data: { alt: 'fixture', category: 'general' },
    file: { data, name: 'image.png', size: data.length, mimetype: 'image/png' },
  })
  expect(await getMediaUsage(payload, image.id)).toEqual([])
  await payload.create({
    collection: 'courses',
    data: {
      title: 'Private',
      slug: 'private',
      description: 'Private',
      startsAt: '2099-08-01T10:00:00Z',
      endsAt: '2099-08-01T11:00:00Z',
      pricingType: 'free',
      revision: 1,
      location: 'Here',
      capacity: 1,
      status: 'active',
      featuredImage: image.id,
    },
  })
  expect(await getMediaUsage(payload, image.id)).toEqual([
    { source: 'Kurs', href: '', label: 'Geschützter Verweis' },
  ])
  await expect(
    editorialWrite(
      payload,
      user,
      { collection: 'media', id: image.id, revision: image.updatedAt },
      (req) =>
        payload.delete({ req, collection: 'media', id: image.id, user, overrideAccess: false }),
    ),
  ).rejects.toMatchObject({ status: 409 })
  expect((await payload.findByID({ collection: 'media', id: image.id })).alt).toBe('fixture')
  for (let i = 0; i < 21; i++)
    await payload.create({
      collection: 'equipment',
      data: { name: 'Fixture ' + i, slug: 'fixture-' + i, summary: 'Fixture', heroImage: image.id },
    })
  const usage = await getMediaUsage(payload, image.id, undefined, {
    ...user,
    roles: ['operations'],
  })
  expect(usage).toHaveLength(22)
  expect(usage.every((item) => item.href === '' && item.label === 'Geschützter Verweis')).toBe(true)
})
it('finds a distant media selection independently of search and pagination', async () => {
  const auth = vi
    .spyOn(editorial, 'requireEditorialContext')
    .mockResolvedValue({ payload, user, hasAccess: true, requestHeaders: new Headers() })
  try {
    await payload.db.drizzle
      .run(sql`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<1001)
 INSERT INTO media (id,filename,alt,category) SELECT i+10000,printf('search-%04d.png',i),'Search','general' FROM n`)
    await payload.db.drizzle
      .run(sql`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<101)
 INSERT INTO forms(id,title) SELECT i+10000,printf('search-%04d',i) FROM n`)
    await payload.db.drizzle
      .run(sql`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<101)
 INSERT INTO equipment(id,name,slug,summary) SELECT i+10000,printf('search-%04d',i),printf('search-%04d',i),'Fixture' FROM n`)
    for (const collection of ['forms', 'equipment'] as const) {
      const middle = await searchRelationships(collection, 'search-', 3, '10101')
      expect(middle.total).toBe(101)
      expect(middle.items.map((row) => row.value)).toEqual(
        expect.arrayContaining(['10051', '10101']),
      )
      expect((await searchRelationships(collection, 'search-', 5, '')).items).toHaveLength(1)
    }
    const first = await searchRelationships('media', 'search-', 1, '11001')
    expect(first.total).toBe(1001)
    expect(first.items.map((item) => item.value)).toContain('11001')
    expect(first.items.map((item) => item.value)).toContain('10001')
    expect((await searchRelationships('media', 'search-', 21, '')).items[0].value).toBe('10501')
    const last = await searchRelationships('media', 'search-', 41, '')
    expect(last.items.map((item) => item.value)).toEqual(['11001'])
    const selections = [
      [10001, 10001],
      [10501, 10051],
      [11001, 10101],
    ]
    const data = new FormData()
    data.set('layout.count', '9')
    data.set('_status', 'published')
    data.set('title', 'Large selectors')
    data.set('slug', 'large-selectors')
    for (const [index, [media, relation]] of selections.entries()) {
      const blocks = [
        {
          blockType: 'hero',
          headline: 'Title',
          copy: 'Body',
          primaryActionLabel: 'Home',
          primaryActionHref: '/',
          heroImage: String(media),
        },
        { blockType: 'form', headline: 'Form', formMode: 'custom', form: String(relation) },
        { blockType: 'tech-details', headline: 'Equipment', equipment: String(relation) },
      ]
      for (const [offset, block] of blocks.entries()) {
        const pos = index * 3 + offset
        data.set('layout.' + pos + '.position', String(pos + 1))
        for (const [field, value] of Object.entries(block))
          data.set('layout.' + pos + '.' + field, value)
      }
    }
    const saved = await editorialWrite(
      payload,
      user,
      { collection: 'pages', id: null, revision: null },
      (req) => saveCollectionDoc(payload, user, 'pages', 'new', data, req),
    )
    if (!('id' in saved)) throw new Error('Missing saved page')
    const page = await payload.findByID({ collection: 'pages', id: saved.id, depth: 0 })
    expect(page.layout).toMatchObject(
      selections.flatMap(([heroImage, relation]) => [
        { heroImage },
        { form: relation },
        { equipment: relation },
      ]),
    )
    auth.mockResolvedValue({
      payload,
      user: { ...user, roles: ['operations'] },
      hasAccess: true,
      requestHeaders: new Headers(),
    })
    await expect(searchRelationships('forms', '', 1, '')).rejects.toThrow('Kein Zugriff')
  } finally {
    auth.mockRestore()
  }
})

it('runs only storage compensation for owned files on rollback', async () => {
  const { withInlineStorageRollback } = await import('@/lib/trustred/editorial-write')
  const before = vi.fn()
  const remove = vi.fn()
  const testStorage = withInlineStorageRollback((config) => ({
    ...config,
    collections: [{ slug: 'media', fields: [], hooks: { afterDelete: [before, remove] } }],
  }))
  const configured = await testStorage({
    db: (await config).db,
    secret: 'isolated-test',
    collections: [{ slug: 'media', fields: [], hooks: { afterDelete: [before] } }],
  })
  const capture = configured.collections?.[0].hooks?.afterChange?.[0]
  if (!capture) throw new Error('Missing capture')
  const local = upload.disableLocalStorage
  upload.disableLocalStorage = true
  try {
    await expect(
      editorialWrite(
        payload,
        user,
        { collection: 'equipment', id: null, revision: null },
        async (req) => {
          req.context.inlineUploadCount = 1
          for (const filename of ['existing.png', req.context.inlineUploadPrefix + 'test.png']) {
            await capture({
              operation: 'create',
              collection: payload.collections.media.config,
              context: req.context,
              req,
              doc: { id: 3, filename },
              previousDoc: {},
              data: {},
            })
          }
          throw new Error('parent failed')
        },
      ),
    ).rejects.toThrow('parent failed')
    expect(before).not.toHaveBeenCalled()
    expect(remove).toHaveBeenCalledTimes(1)
    expect(remove.mock.calls[0][0].doc.filename).toMatch(/^inline-.*-test.png$/)
  } finally {
    upload.disableLocalStorage = local
  }
})

it('publishes ordered hero uploads with independent alternative text and captions', async () => {
  const data = new FormData()
  data.set('layout.count', '2')
  data.set('_status', 'published')
  data.set('title', 'Upload order')
  data.set('slug', 'upload-order')
  for (const index of [0, 1]) {
    const base = 'layout.' + index + '.'
    data.set(base + 'blockType', 'hero')
    data.set(base + 'position', String(2 - index))
    data.set(base + 'headline', 'Hero ' + index)
    data.set(base + 'copy', 'Copy')
    data.set(base + 'primaryActionLabel', 'Home')
    data.set(base + 'primaryActionHref', '/')
    data.set(base + 'heroImageUploadAlt', 'Alt ' + index)
    data.set(base + 'heroImageUploadCaption', 'Caption ' + index)
    const bytes = await sharp({
      create: { width: 10, height: 10, channels: 3, background: index ? 'red' : 'blue' },
    })
      .png()
      .toBuffer()
    data.set(
      base + 'heroImageUpload',
      new File([new Uint8Array(bytes)], 'example.png', { type: 'image/png' }),
    )
  }
  const created = await editorialWrite(
    payload,
    user,
    { collection: 'pages', id: null, revision: null },
    (req) => saveCollectionDoc(payload, user, 'pages', 'new', data, req),
  )
  if (!('id' in created)) throw new Error('Expected page')
  const current = await payload.findByID({ collection: 'pages', id: created.id, depth: 1 })
  expect(current.layout).toMatchObject(
    [1, 0].map((index) => ({
      headline: 'Hero ' + index,
      heroImage: { alt: 'Alt ' + index, caption: 'Caption ' + index },
    })),
  )
  const saved = await readdir(directory)
  await expect(
    editorialWrite(payload, user, { collection: 'pages', id: null, revision: null }, (req) =>
      saveCollectionDoc(payload, user, 'pages', 'new', data, req),
    ),
  ).rejects.toThrow()
  expect(await readdir(directory)).toEqual(saved)
})

it('rejects stale grants before a destructive callback', async () => {
  const change = vi.fn()
  await expect(
    editorialWrite(
      payload,
      { ...user, roles: ['editor'] },
      { collection: 'faqs', id: null, revision: null },
      change,
    ),
  ).rejects.toMatchObject({ status: 403 })
  expect(change).not.toHaveBeenCalled()
})

it.each([1, 2])(
  'rolls back local uploads after file %i for each failure class, then allows a retry',
  async (position) => {
    const prior = (await readdir(directory)).sort()
    const count = (await payload.count({ collection: 'media' })).totalDocs
    const files = await sharp({
      create: { width: 10, height: 10, channels: 3, background: 'green' },
    })
      .png()
      .toBuffer()
    const data = new FormData()
    data.set('name', 'Retry ' + position)
    data.set('slug', 'retry-' + position)
    data.set('summary', 'Retry')
    data.set('compartments.count', '1')
    data.set('compartments.0.code', 'Retry')
    data.set('compartments.0.title', 'Retry')
    for (const name of ['heroImageUpload', 'compartments.0.imageUpload'])
      data.set(name, new File([new Uint8Array(files)], 'example.png', { type: 'image/png' }))
    const save = () =>
      editorialWrite(payload, user, { collection: 'equipment', id: null, revision: null }, (req) =>
        saveCollectionDoc(payload, user, 'equipment', 'new', data, req),
      )
    const hooks = payload.collections.media.config.hooks.afterChange
    for (const failure of ['storage', 'validation', 'database']) {
      let seen = 0
      hooks.push(async ({ doc, req }) => {
        if (++seen !== position) return doc
        if (failure === 'validation')
          throw new ValidationError({ errors: [{ path: 'summary', message: 'Missing' }] })
        if (failure === 'database') {
          await req.payload.db.drizzle.run(sql`SELECT * FROM missing_editorial_fixture`)
        }
        throw Object.assign(new Error('Synthetic storage failure'), { code: 'EIO' })
      })
      try {
        await expect(save()).rejects.toThrow()
        expect(seen).toBe(position)
        expect((await readdir(directory)).sort()).toEqual(prior)
        expect((await payload.count({ collection: 'media' })).totalDocs).toBe(count)
        expect(
          (
            await payload.count({
              collection: 'equipment',
              where: { slug: { equals: 'retry-' + position } },
            })
          ).totalDocs,
        ).toBe(0)
      } finally {
        hooks.pop()
      }
    }
    await save()
    expect((await payload.count({ collection: 'media' })).totalDocs).toBe(count + 2)
    expect(
      (
        await payload.count({
          collection: 'equipment',
          where: { slug: { equals: 'retry-' + position } },
        })
      ).totalDocs,
    ).toBe(1)
  },
)
