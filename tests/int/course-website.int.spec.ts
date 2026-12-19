// @vitest-environment node
import { getPayload } from 'payload'
import { expect, it } from 'vitest'
import { getPageBySlug, getSiteSettings } from '@/lib/trustred/cms'
import { reservedCourseSlugs } from '@/lib/trustred/courses/validation'
import { resultMessage, signedResult } from '@/lib/trustred/courses/payment-result'
import config from '@/payload.config'

it('preserves existing pages, reserves fixed paths and only links published legal pages', async () => {
  const payload = await getPayload({ config: await config })
  const data = {
    title: 'Kurse',
    slug: 'kurse',
    layout: [
      {
        blockType: 'courses' as const,
        headline: 'Kurse',
        limit: 3,
        selection: 'upcoming' as const,
      },
    ],
    _status: 'published' as const,
  }
  const page = await payload.create({ collection: 'pages', data })
  const enable = () => payload.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
  await expect(enable()).rejects.toThrow(/umbenennen/)
  expect((await getPageBySlug('kurse'))?.id).toBe(page.id)
  await payload.update({ collection: 'pages', id: page.id, data: { slug: 'angebote' } })
  await enable()
  await expect(payload.create({ collection: 'pages', data })).rejects.toThrow(/reserviert/)
  await payload.create({
    collection: 'pages',
    data: { ...data, title: 'Impressum', slug: 'impressum', showInNavigation: false },
  })
  await payload.create({
    collection: 'pages',
    data: { ...data, title: 'Datenschutz', slug: 'datenschutz', _status: 'draft' },
    draft: true,
  })
  const settings = await getSiteSettings()
  expect(settings.legalLinks).toEqual([{ href: '/impressum', label: 'Impressum' }])
  expect(settings.navigation.filter((item) => item.href === '/kurse')).toHaveLength(1)
  for (const slug of reservedCourseSlugs) {
    await expect(
      payload.create({
        collection: 'courses',
        data: {
          slug,
          title: 'Test',
          location: 'Berlin',
          description: 'Test',
          capacity: 1,
          status: 'draft',
          pricingType: 'free',
          revision: 1,
          startsAt: '2099-01-01',
          endsAt: '2099-01-02',
        },
      }),
    ).rejects.toThrow()
  }
})

it('only displays a current payment result on the matching page', () => {
  const value = signedResult('success')
  expect(resultMessage(value, false)).toContain('keine Platzzusage')
  expect(resultMessage(value, true)).toBeNull()
  expect(resultMessage(value.replace('success', 'pending'), false)).toBeNull()
  expect(resultMessage(signedResult('success', Date.now() - 1), false)).toBeNull()
  expect(resultMessage(signedResult('review'), false)).toContain('geprüft')
  expect(resultMessage(signedResult('pending'), false)).toContain('ausstehend')
  expect(resultMessage(signedResult('expired'), true)).toContain('abgelaufen')
  expect(resultMessage(signedResult('cancelled'), true)).toContain('abgebrochen')
})
