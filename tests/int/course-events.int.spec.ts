// @vitest-environment node
import { createEventIcs } from '@/lib/trustred/ics'
import { deleteCourse } from '@/lib/trustred/courses/lifecycle'
import { createLocalReq, getPayload } from 'payload'
import { expect, it } from 'vitest'

import { getFeedItems, getPublicEventBySlug, getPublicEvents } from '@/lib/trustred/cms'
import { withEventActions } from '@/lib/trustred/courses/event-actions'
import { coursePickerOptions } from '@/lib/trustred/courses/picker'
import { loadCollectionDocById, saveCollectionDoc } from '@/lib/trustred/editorial'
import { editorialWrite } from '@/lib/trustred/editorial-write'
import config from '@/payload.config'

it('links events through the editor without publishing the relationship or internal events', async () => {
  const payload = await getPayload({ config: await config })
  const user = await payload.create({
    collection: 'users',
    context: { trustedUserProvisioning: true },
    data: {
      displayName: 'Events',
      email: 'events@example.test',
      password: crypto.randomUUID(),
      roles: ['operations', 'course-admin'],
    },
  })
  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
  const course = await payload.create({
    collection: 'courses',
    data: {
      title: 'Training',
      slug: 'training',
      description: 'Training',
      location: 'Centre',
      startsAt: '2099-05-01T22:30:00Z',
      endsAt: '2099-05-02T03:00:00Z',
      capacity: 1,
      revision: 1,
      pricingType: 'free',
      status: 'active',
    },
  })
  expect(await coursePickerOptions(payload)).toEqual([
    { id: course.id, startsAt: course.startsAt, title: course.title },
  ])
  const form = new FormData()
  for (const [key, value] of Object.entries({
    eventType: 'ausbildung',
    title: 'Termin',
    slug: 'termin',
    visibility: 'public',
    summary: 'Termin',
    location: 'Ort',
    startsAt: '2099-05-01T22:30',
    course: String(course.id),
    registrationEnabled: 'on',
  }))
    form.set(key, value)
  const created = await saveCollectionDoc(payload, user, 'events', 'new', form)
  if (!('id' in created)) throw new Error('Expected one event')
  const { id } = created
  expect((await loadCollectionDocById(payload, user, 'events', id)).courseId).toBe(course.id)
  await expect(
    deleteCourse(await createLocalReq({ user }, payload), course.id, 1),
  ).rejects.toMatchObject({ status: 409 })
  const event = await payload.findByID({
    collection: 'events',
    id,
    overrideAccess: false,
    depth: 5,
  })
  expect(event).not.toHaveProperty('courseId')
  expect(event.registrationEnabled).toBe(true)
  const calendar = createEventIcs((await getPublicEvents())[0])
  expect(calendar.match(/BEGIN:VEVENT/g)).toHaveLength(1)
  expect(calendar).toContain('SUMMARY:Termin')
  expect(calendar).not.toMatch(/Training|kurse/)
  expect(await getPublicEvents()).toMatchObject([{ id, courseAction: { href: '/kurse/training' } }])
  expect(await getFeedItems('events', 10)).toMatchObject([
    { id, courseAction: { label: 'Kurs ansehen' } },
  ])
  const race = await payload.create({
    collection: 'courses',
    data: {
      title: 'Race',
      slug: 'race',
      description: 'Training',
      location: 'Centre',
      startsAt: course.startsAt,
      endsAt: course.endsAt,
      capacity: 1,
      revision: 1,
      pricingType: 'free',
      status: 'active',
    },
  })
  form.set('course', String(race.id))
  const req = await createLocalReq({ user }, payload)
  const [link, remove] = await Promise.allSettled([
    saveCollectionDoc(payload, user, 'events', String(id), form),
    deleteCourse(req, race.id, 1),
  ])
  expect([link, remove].filter((x) => x.status === 'fulfilled')).toHaveLength(1)
  const saved = await loadCollectionDocById(payload, user, 'events', id)
  expect(saved.courseId).toBe(link.status === 'fulfilled' ? race.id : course.id)
  form.set('course', String(course.id))
  await editorialWrite(
    payload,
    user,
    { collection: 'events', id, revision: saved.updatedAt },
    (eventReq) => saveCollectionDoc(payload, user, 'events', String(id), form, eventReq),
  )
  expect((await loadCollectionDocById(payload, user, 'events', id)).courseId).toBe(course.id)
  if (link.status === 'fulfilled')
    await deleteCourse(await createLocalReq({ user }, payload), race.id, 1)
  form.set('slug', 'intern')
  form.set('visibility', 'internal')
  await saveCollectionDoc(payload, user, 'events', 'new', form)
  expect(await getPublicEventBySlug('intern')).toBeNull()
  expect(await getPublicEvents()).toHaveLength(1)

  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'disabled' } })
  expect(await coursePickerOptions(payload)).toBeNull()
  expect(await withEventActions(payload, [event])).toMatchObject([{ courseAction: null }])
  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
  await payload.update({ collection: 'courses', id: course.id, data: { status: 'archived' } })
  expect(await coursePickerOptions(payload)).toEqual([])
  expect(await withEventActions(payload, [event])).toMatchObject([{ courseAction: null }])

  form.set('slug', 'termin')
  form.set('visibility', 'public')
  await saveCollectionDoc(payload, user, 'events', String(id), form)
  form.set('course', '')
  await saveCollectionDoc(payload, user, 'events', String(id), form)
  expect((await getPublicEvents())[0]).not.toHaveProperty('courseAction')
  form.set('course', String(course.id))
  await expect(saveCollectionDoc(payload, user, 'events', String(id), form)).rejects.toMatchObject({
    status: 400,
  })
})
