import sharp from 'sharp'
import { test, expect } from '@playwright/test'
import { login } from '../helpers/login'
import { testUser } from '../helpers/seedUser'

const origin = 'http://localhost:3000'
test.setTimeout(60_000)
test('retains pending hero files and metadata through duplicate, reorder and removal', async ({
  page,
}) => {
  await login({ page, user: testUser })
  await page.goto(origin + '/manage/content/pages/new')
  await page.getByRole('button', { name: 'Nur essenziell' }).click()
  const slug = 'hero-' + crypto.randomUUID()
  await page.locator('[name=title]').fill(slug)
  await page.locator('[name=slug]').fill(slug)
  await page.locator('[name=_status]').selectOption('published')
  await page.locator('[name=showInNavigation]').uncheck()
  const upload = (i: number) => page.locator(`[name="layout.${i}.heroImageUpload"]`)
  const alt = (i: number) => page.locator(`[name="layout.${i}.heroImageUploadAlt"]`)
  const add = async (i: number, name: string) => {
    await upload(i).setInputFiles({
      name: name + '.png',
      mimeType: 'image/png',
      buffer: await sharp({
        create: { width: 10, height: 10, channels: 3, background: i ? 'red' : 'blue' },
      })
        .png()
        .toBuffer(),
    })
    await alt(i).fill(name)
    await page.locator(`[name="layout.${i}.heroImageUploadCaption"]`).fill(name + ' caption')
    const headline = page.getByRole('textbox', { name: 'Headline', exact: true })
    await headline.fill(name)
    await headline.blur()
  }
  await add(0, 'first')
  await page.getByRole('button', { name: 'Duplizieren', exact: true }).first().click()
  await expect(alt(1)).toHaveValue('')
  await add(1, 'second')
  await page.getByRole('button', { name: 'Hoch', exact: true }).nth(1).click()
  await expect(alt(0)).toHaveValue('second')
  await expect(alt(1)).toHaveValue('first')
  await page.getByRole('button', { name: 'Duplizieren', exact: true }).nth(1).click()
  await page.getByRole('button', { name: 'Entfernen', exact: true }).nth(2).click()
  expect(await upload(0).evaluate((el) => (el as HTMLInputElement).files?.[0].name)).toBe(
    'second.png',
  )
  expect(await upload(1).evaluate((el) => (el as HTMLInputElement).files?.[0].name)).toBe(
    'first.png',
  )
  await page.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(page).toHaveURL(origin + '/manage/content/pages', { timeout: 15000 })
  await page.reload()
  const response = await page.request.get(origin + '/api/pages?depth=1&where[slug][equals]=' + slug)
  expect(response.ok()).toBe(true)
  const [saved] = (await response.json()).docs
  expect(saved.layout).toMatchObject(
    ['second', 'first'].map((name) => ({
      headline: name,
      heroImage: { alt: name, caption: name + ' caption' },
    })),
  )
})

test('keeps unsaved answers on conflict and lets an editor cancel deletion', async ({
  page,
  context,
}) => {
  await login({ page, user: testUser })
  const response = await page.request.post(origin + '/api/faqs', {
    headers: { origin },
    data: { question: 'Redaktion', answer: 'Original' },
  })
  expect(response.ok()).toBe(true)
  const id = (await response.json()).doc.id
  const url = origin + '/manage/content/faqs/' + id
  const other = await context.newPage()
  await page.goto(url)
  await page.getByRole('button', { name: 'Nur essenziell' }).click()
  await other.goto(url)
  await page.getByRole('button', { name: /Eintrag löschen/ }).click()
  await expect(page.getByRole('dialog')).toContainText('Redaktion')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.locator('[name=answer]').fill('First')
  await page.locator('[name=question]').press('Enter')
  await expect(page).toHaveURL(origin + '/manage/content/faqs')
  await other.locator('[name=answer]').fill('Second')
  await other.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(other.getByText(/inzwischen geändert/)).toBeVisible()
  await expect(other.locator('[name=answer]')).toHaveValue('Second')
  await page.goto(url)
  await expect(page.locator('[name=answer]')).toHaveValue('First')
  await page.getByRole('button', { name: /Eintrag löschen/ }).click()
  await page.getByRole('button', { name: 'Dauerhaft löschen' }).click()
  await expect(page).toHaveURL(origin + '/manage/content/faqs')
})

test.describe('Site time in both course pickers', () => {
  test.use({ timezoneId: 'America/Los_Angeles' })
  test('matches the public course at midnight and Berlin clock changes', async ({ page }) => {
    const url = process.env.TRUSTRED_E2E_DATABASE_URL
    if (!url?.startsWith('file:') || !url.includes('/trustred-playwright-'))
      throw new Error('Isolated database required')
    const { createClient } = await import('@libsql/client')
    const db = createClient({ url })
    const prefix = 'clock-' + crypto.randomUUID()
    const samples = [
      ['2099-03-29T01:15:00Z', '29.03.2099', '03:15'],
      ['2099-10-25T01:15:00Z', '25.10.2099', '02:15'],
      ['2099-05-01T22:30:00Z', '02.05.2099', '00:30'],
    ]
    await login({ page, user: testUser })
    // A previous registration may have queued mail. Only undo our own activation.
    const currentMode = (await db.execute('SELECT mode FROM course_settings')).rows[0]?.mode
    const setMode = async (mode: string) => {
      if (currentMode && currentMode !== 'disabled') return
      const response = await page.request.post(origin + '/api/globals/course-settings', {
        headers: { origin },
        data: { mode },
      })
      expect(response.ok()).toBe(true)
    }
    try {
      await setMode('paused')
      for (const [i, [start, date, time]] of samples.entries()) {
        const slug = prefix + '-' + i
        await db.execute({
          sql: `INSERT INTO courses (title,slug,description,location,starts_at,ends_at,capacity,status)
        VALUES(?,?,'Fixture','Berlin',?,?,1,'active')`,
          args: [slug, slug, start, new Date(Date.parse(start) + 3600000).toISOString()],
        })
        await page.goto(origin + '/kurse/' + slug)
        await expect(page.locator('article').first()).toContainText(date + ' · ' + time)
      }
      await page.goto(origin + '/manage/content/events/new')
      await page.getByRole('button', { name: 'Nur essenziell' }).click()
      for (const [i, [, date, time]] of samples.entries()) {
        await expect(
          page.locator('[name=course] option').filter({ hasText: prefix + '-' + i }),
        ).toContainText(date + ', ' + time)
      }
      await page.goto(origin + '/manage/content/pages/new')
      await page
        .getByRole('button', { name: /Kursliste.*Nächste Kurse/i })
        .first()
        .click()
      await page.getByLabel(/Kursauswahl/).selectOption('manual')
      for (const [i, [, date, time]] of samples.entries()) {
        await expect(
          page
            .getByLabel(/Kurs hinzufügen/)
            .locator('option')
            .filter({ hasText: prefix + '-' + i }),
        ).toContainText(date + ', ' + time)
      }
    } finally {
      await db.execute({ sql: 'DELETE FROM courses WHERE slug LIKE ?', args: [prefix + '-%'] })
      db.close()
      await setMode('disabled')
    }
  })
})

test('announces login failures, resets the password and retries by keyboard', async ({ page }) => {
  await page.goto(origin + '/manage/login')
  await page.getByRole('button', { name: 'Nur essenziell' }).click()
  const form = page.locator('form[action="/manage/auth/login"]')
  const password = form.locator('[name=password]')
  await form.locator('[name=email]').fill(testUser.email)
  for (const [status, label] of [
    [401, 'Zugangsdaten'],
    [429, '1 Minute'],
    [503, 'derzeit nicht möglich'],
  ] as const) {
    await page.route(
      '**/manage/auth/login',
      (route) =>
        route.fulfill({ status, headers: { 'Retry-After': '60' }, body: 'Synthetic error' }),
      { times: 1 },
    )
    await password.fill('synthetic')
    await password.press('Enter')
    const alert = form.getByRole('alert')
    await expect(alert).toContainText(label)
    await expect(alert).toBeFocused()
    await expect(password).toHaveValue('')
    await expect(form.getByRole('link', { name: 'Passwort vergessen?' })).toHaveAttribute(
      'href',
      '/admin/forgot',
    )
  }
  await password.fill(testUser.password)
  await password.press('Enter')
  await expect(page).toHaveURL(origin + '/manage')
})

test('recovers a stale payment review and assigns it by keyboard without contacting a provider', async ({
  page,
}) => {
  const url = process.env.TRUSTRED_E2E_DATABASE_URL
  if (!url?.startsWith('file:') || !url.includes('/trustred-playwright-'))
    throw new Error('Isolated database required')
  const { createClient } = await import('@libsql/client')
  const db = createClient({ url })
  await login({ page, user: testUser })
  const currentMode = (await db.execute('SELECT mode FROM course_settings')).rows[0]?.mode
  const settings = origin + '/api/globals/course-settings'
  try {
    if (!currentMode || currentMode === 'disabled') {
      expect(
        (await page.request.post(settings, { headers: { origin }, data: { mode: 'paused' } })).ok(),
      ).toBe(true)
    }
    await db.execute(
      "INSERT INTO courses (id,title,slug,description,location,starts_at,ends_at,capacity,status) VALUES(50001,'UX','ux-pay','Test','Test','2099-01-01','2099-01-02',10,'active')",
    )
    await db.execute(
      "INSERT INTO course_reservations (id,course_id,fingerprint) VALUES(50001,50001,'ux-review')",
    )
    await db.execute(
      "INSERT INTO course_payments (id,course_id,reservation_id,reserved_registration_id,registration_input,provider,request_id,expected_amount_cents,expected_currency,status,revision) VALUES(50001,50001,50001,'ux-review','{}','paypal','ux-review',100,'EUR','requires_review',1)",
    )
    await page.goto(origin + '/manage/courses/payments')
    await page.getByRole('button', { name: 'Nur essenziell' }).click()
    const assign = page.getByRole('button', { name: 'Prüfung übernehmen', exact: true })
    await expect(assign).toBeVisible()
    await db.execute('UPDATE course_payments SET revision=2 WHERE id=50001')
    await assign.press('Enter')
    await expect(page.locator('form [role=alert]')).toBeFocused()
    await page.reload()
    await assign.press('Enter')
    await expect(page.getByText('Prüfung gespeichert.')).toBeVisible()
    expect(
      (await db.execute('SELECT revision FROM course_payments WHERE id=50001')).rows[0].revision,
    ).toBe(3)
  } finally {
    await db.execute(
      "DELETE FROM course_activity WHERE entity_type='payment' AND entity_id='50001'",
    )
    await db.execute('DELETE FROM course_payments WHERE id=50001')
    await db.execute('DELETE FROM course_reservations WHERE id=50001')
    await db.execute('DELETE FROM courses WHERE id=50001')
    if (!currentMode || currentMode === 'disabled') {
      expect(
        (await page.request.post(settings, { headers: { origin }, data: { mode: 'disabled' } })).ok(),
      ).toBe(true)
    }
    db.close()
  }
})
