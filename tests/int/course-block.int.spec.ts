// @vitest-environment node
import { sql } from '@payloadcms/db-sqlite'
import { getPayload, type Payload } from 'payload'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, expect, it } from 'vitest'

import { PageRenderer } from '@/components/trustred/PageRenderer'
import { getPageBySlug } from '@/lib/trustred/cms'
import { parseCourseSelection } from '@/lib/trustred/course-selection'
import { coursePickerOptions } from '@/lib/trustred/courses/picker'
import { createDefaultPageBlock, summarizePageBlock } from '@/lib/trustred/page-builder'
import { getBlockValidationIssues } from '@/lib/trustred/page-block-validation'
import type { PageCoursesBlock } from '@/payload-types'
import config from '@/payload.config'

let payload: Payload

const block: PageCoursesBlock = {
  blockType: 'courses',
  selection: 'manual',
  courseIds: '1,2,3',
  headline: 'Kursliste',
  limit: 1,
}

async function render(courseBlock: PageCoursesBlock) {
  return renderToStaticMarkup(
    await PageRenderer({
      currentTimestamp: 0,
      page: { title: 'Test', layout: [courseBlock] },
      pathname: '/',
    }),
  )
}

beforeAll(async () => {
  payload = await getPayload({ config: await config })
  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
  await payload.db.drizzle
    .run(sql`INSERT INTO courses(id,title,slug,description,location,starts_at,ends_at,capacity,status)
    VALUES (1,'Private','draft','Private','Test','2099-01-01T10:00:00Z','2099-01-01T14:00:00Z',1,'draft'),
      (2,'Manual','second','Test','Test','2099-01-02T10:00:00Z','2099-01-02T14:00:00Z',1,'active'),
      (3,'Upcoming','first','Test','Test','2099-01-01T10:00:00Z','2099-01-01T14:00:00Z',1,'active')`)
})

it('validates ordered selections and keeps editor defaults consistent', () => {
  const defaults = createDefaultPageBlock('courses')
  expect(defaults).toMatchObject({
    selection: 'upcoming',
    limit: 3,
    showAvailability: true,
    showCatalogueLink: true,
  })
  expect(getBlockValidationIssues(defaults, [])).toEqual([])
  expect(summarizePageBlock(block)).toContain('3 ausgewählt')
  expect(
    getBlockValidationIssues({ ...block, courseIds: null, limit: 1.5, headline: '' }, []),
  ).toHaveLength(3)
  for (const ids of [
    '0',
    '1,1',
    '1,',
    '1.2',
    '1e3',
    '9007199254740992',
    '1,2,3,4,5,6,7,8,9,10,11,12,13',
  ]) {
    expect(parseCourseSelection(ids)).toEqual([])
  }
})

it('prevents relationship expansion and renders only eligible courses before applying the limit', async () => {
  const page = await payload.create({
    collection: 'pages',
    data: { title: 'Test', slug: 'course-block', layout: [block], _status: 'published' },
  })
  const publicPage = await payload.findByID({
    collection: 'pages',
    id: page.id,
    depth: 4,
    overrideAccess: false,
  })
  expect(JSON.stringify(publicPage)).not.toContain('Private')
  expect(publicPage.layout[0]).not.toHaveProperty('courseIds')
  const saved = (await getPageBySlug('course-block'))?.layout[0]
  if (saved?.blockType !== 'courses') throw new Error('Missing course block')
  expect(saved.courseIds).toBe('1,2,3')
  expect((await coursePickerOptions(payload))?.map(({ id }) => id)).toEqual([3, 2])
  const editor = await payload.create({
    collection: 'users',
    context: { trustedUserProvisioning: true },
    data: {
      displayName: 'Editor',
      email: 'editor@example.test',
      password: crypto.randomUUID(),
      roles: ['editor'],
    },
  })
  const preview = await payload.findByID({
    collection: 'pages',
    id: page.id,
    user: editor,
    overrideAccess: false,
    draft: true,
  })
  const selection = preview.layout[0]
  if (selection?.blockType !== 'courses') throw new Error('Missing course block in preview')
  const html = await render(saved)
  expect(await render(selection)).toBe(html)
  expect(html).toContain('/kurse/second')
  expect(html).not.toMatch(/Private|Upcoming/)
  expect(html).toContain('Alle Kurse')
  expect(html).toContain('Anmeldung pausiert')
  const automatic = await render({
    ...saved,
    selection: 'upcoming',
    showAvailability: false,
    showCatalogueLink: false,
  })
  expect(automatic).toContain('/kurse/first')
  expect(automatic).not.toMatch(/Alle Kurse|Anmeldung pausiert|Manual/)
  for (const courseIds of ['1', '99', '', null])
    expect(await render({ ...saved, courseIds })).toBe('')
})

it('rejects invalid limits and duplicate manual choices on publication', async () => {
  for (const invalid of [{ limit: 1.5 }, { courseIds: '1,1' }, { courseIds: null }]) {
    await expect(
      payload.create({
        collection: 'pages',
        data: {
          title: 'Invalid',
          slug: 'invalid',
          layout: [{ ...block, ...invalid }],
          _status: 'published',
        },
      }),
    ).rejects.toMatchObject({ name: 'ValidationError' })
  }
})

it('hides the entire block and the editor picker while disabled', async () => {
  await payload.db.drizzle.run(sql`UPDATE course_settings SET mode='disabled'`)
  expect(await coursePickerOptions(payload)).toBeNull()
  expect(await render(block)).toBe('')
})
