// @vitest-environment node
import { sql } from '@payloadcms/db-sqlite'
import { afterEach, expect, it, vi } from 'vitest'
import sitemap from '@/app/sitemap'
import { getPageBySlug, getPayloadClient, getSiteSettings } from '@/lib/trustred/cms'
import { operationArchive, postArchive, equipmentArchive } from '@/lib/trustred/archive'
import { courseMetadata } from '@/lib/trustred/courses/discovery'

afterEach(() => vi.unstubAllEnvs())
it('resolves a large nested tree and paginates only public archive records', async () => {
  const payload = await getPayloadClient()
  const db = payload.db.drizzle
  await db.run(sql`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<202)
 INSERT INTO pages(id,slug,title,_status) SELECT i,'page-'||i,'Page '||i,CASE WHEN i=202 THEN 'draft' ELSE 'published' END FROM n`)
  await db.run(sql`INSERT INTO pages_breadcrumbs(_order,_parent_id,id,doc_id,url,label)
 SELECT 1,id,'a'||id,201,'/page-201','Page 201' FROM pages`)
  await db.run(sql`INSERT INTO pages_breadcrumbs(_order,_parent_id,id,doc_id,url,label)
 SELECT 2,id,'b'||id,id,'/page-201/'||slug,title FROM pages WHERE id<>201`)
  expect((await getPageBySlug('page-201'))?.id).toBe(201)
  expect((await getPageBySlug('page-201/page-200'))?.id).toBe(200)
  expect(await getPageBySlug('page-200')).toBeNull()
  expect(await getPageBySlug('page-201/page-202')).toBeNull()
  expect((await getSiteSettings()).navigation).toHaveLength(201)
  await db.run(
    sql`INSERT INTO posts(title,slug,_status,category) SELECT title,slug,_status,'jugend' FROM pages`,
  )
  await db.run(sql`INSERT INTO operations(operation_number,alarm_code,category,started_at,location,summary,is_public)
 SELECT slug,'test','brand','2025-12-31T23:30:00.000Z','Test',title,_status='published' FROM pages`)
  await db.run(sql`INSERT INTO equipment(name,slug,summary) SELECT title,slug,title FROM pages`)
  const posts = await postArchive({ seite: '17' })
  expect(posts.counts.jugend).toBe(201)
  expect(posts.docs).toHaveLength(9)
  expect((await equipmentArchive({ seite: '17' })).docs).toHaveLength(10)
  const operations = await operationArchive({ seite: '9', art: 'brand', jahr: '2026' })
  expect(operations.years).toEqual(['2026'])
  expect(operations.total).toBe(201)
  expect(operations.docs).toHaveLength(1)
})
it('indexes only opted-in public courses and never transaction URLs', async () => {
  const payload = await getPayloadClient()
  vi.stubEnv('TRUSTRED_INDEX_COURSES', 'true')
  expect(await courseMetadata()).toEqual({})
  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
  await payload.db.drizzle
    .run(sql`INSERT INTO courses(id,title,slug,description,location,starts_at,ends_at,capacity,status,waiting_list_enabled)
 VALUES (1,'A','one','Test','Test','2099-01-02T10:00:00Z','2099-01-02T14:00:00Z',1,'active',0),
 (2,'B','two','Test','Test','2099-01-02T10:00:00Z','2099-01-02T14:00:00Z',1,'draft',0)`)
  const urls = async () =>
    (await sitemap())
      .map((item) => new URL(item.url).pathname)
      .filter((path) => path.startsWith('/kurse'))
  expect(await urls()).toEqual(['/kurse', '/kurse/one'])
  expect(await courseMetadata('one')).toMatchObject({
    robots: { index: true },
    alternates: { canonical: 'http://localhost:3000/kurse/one' },
  })
  expect(await courseMetadata('zahlung')).toEqual({})
  vi.stubEnv('TRUSTRED_INDEX_COURSES', 'false')
  expect(await urls()).toEqual([])
})

it('uses saved preset and custom messages consistently in publication and preview', async () => {
  const { getPublicForm, getRenderablePublicForm, renderableFormCopy, getPublicFormConfig } =
    await import('@/lib/trustred/public-forms')
  const { createLexicalTextContent } = await import('@/lib/trustred/lexical')
  const payload = await getPayloadClient()
  for (const key of ['contact', 'join'] as const) {
    const form = await getPublicForm(key)
    const updated = await payload.update({
      collection: 'forms',
      id: form.id,
      data: { confirmationMessage: createLexicalTextContent('Antwort ' + key) },
    })
    const copy = renderableFormCopy(updated, getPublicFormConfig(key))
    expect(copy.successMessage).toBe('Antwort ' + key)
    expect((await getRenderablePublicForm({ kind: 'preset', key }))?.successMessage).toBe(
      copy.successMessage,
    )
    expect((await getRenderablePublicForm({ kind: 'custom', id: form.id }))?.successMessage).toBe(
      copy.successMessage,
    )
    expect(
      renderableFormCopy(
        { confirmationMessage: createLexicalTextContent('   ') },
        getPublicFormConfig(key),
      ).successMessage,
    ).toBe(getPublicFormConfig(key).successMessage)
  }
})

it('resolves renamed and moved descendants and rejects duplicate leaf slugs across branches', async () => {
  const payload = await getPayloadClient()
  const make = (slug: string, parent?: number) =>
    payload.create({
      collection: 'pages',
      data: {
        slug,
        title: slug,
        parent,
        _status: 'published',
        layout: [{ blockType: 'youtube', headline: 'Test', videoId: 'abcdefghijk' }],
      },
    })
  const a = await make('ast-a'),
    b = await make('ast-b')
  const leaf = await make('blatt', a.id)
  expect((await getPageBySlug('ast-a/blatt'))?.id).toBe(leaf.id)
  await expect(make('blatt', b.id)).rejects.toThrow()
  await payload.update({ collection: 'pages', id: a.id, data: { slug: 'neuer-ast' } })
  expect(await getPageBySlug('ast-a/blatt')).toBeNull()
  expect((await getPageBySlug('neuer-ast/blatt'))?.id).toBe(leaf.id)
  await payload.update({ collection: 'pages', id: leaf.id, data: { parent: b.id } })
  expect(await getPageBySlug('neuer-ast/blatt')).toBeNull()
  expect((await getPageBySlug('ast-b/blatt'))?.id).toBe(leaf.id)
  await payload.update({ collection: 'pages', id: leaf.id, data: { _status: 'draft' } })
  expect(await getPageBySlug('ast-b/blatt')).toBeNull()
})
