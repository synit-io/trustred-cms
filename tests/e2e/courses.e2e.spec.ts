import { readFile } from 'node:fs/promises'
import { createClient } from '@libsql/client'
import { test, expect } from '@playwright/test'

import { testUser } from '../helpers/seedUser'

const origin = 'http://localhost:3000'
const headers = { origin }

test('retains settings while correcting intake failures and open obligations', async ({ page }) => {
  test.setTimeout(90000)
  const url = process.env.TRUSTRED_E2E_DATABASE_URL
  if (!url?.startsWith('file:') || !url.includes('/trustred-playwright-'))
    throw new Error('Isolated Playwright database required')
  const db = createClient({ url })
  const smtp = (
    await db.execute('SELECT smtp_enabled,smtp_host,smtp_from_email FROM site_settings')
  ).rows[0]
  try {
    const login = await page.request.post(origin + '/manage/auth/login', {
      headers,
      data: { email: testUser.email, password: testUser.password },
    })
    expect(login.ok()).toBe(true)
    await db.execute(
      "INSERT INTO pages(id,title,slug,_status) VALUES(-2301,'Conflict','kurse','draft')",
    )
    await page.goto(origin + '/manage/settings/courses')
    await page.getByRole('button', { name: 'Nur essenziell' }).click()
    const mode = page.locator('[name=mode]')
    const recipient = page.locator('[name=notificationEmail]')
    const save = page.getByRole('button', { name: 'Kurseinstellungen speichern' })
    const message = page.locator('form [role=alert]')
    const fail = async (reason: string) => {
      await save.click()
      await expect(message).toContainText(reason)
      await expect(message).toBeFocused()
      await expect(recipient).toHaveValue('preserved@example.test')
    }
    const submit = async (value: string) => {
      await save.click()
      await expect(page.getByText('Kurseinstellungen gespeichert.')).toBeVisible()
      await expect
        .poll(async () => (await db.execute('SELECT mode FROM course_settings')).rows[0]?.mode)
        .toBe(value)
      await expect(save).toBeEnabled()
      await expect(recipient).toHaveValue('preserved@example.test')
    }
    await recipient.fill('preserved@example.test')
    await mode.selectOption('paused')
    await fail('Pfad /kurse')
    await db.execute('DELETE FROM pages WHERE id=-2301')
    await submit('paused')
    await mode.selectOption('open')
    await db.execute(
      "UPDATE site_settings SET smtp_enabled=1,smtp_host='localhost',smtp_from_email='staff@example.test'",
    )
    await db.execute(
      "INSERT INTO pages(id,title,slug,_status) VALUES(-2302,'Notice','datenschutz','published')",
    )
    await fail('Kursdienst')
    await db.execute(
      "UPDATE course_settings SET worker_heartbeat_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),worker_drain_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),worker_payments_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),worker_notifications_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')",
    )
    await db.execute('UPDATE site_settings SET smtp_enabled=0')
    await fail('SMTP')
    await db.execute('UPDATE site_settings SET smtp_enabled=1')
    await db.execute("UPDATE pages SET _status='draft' WHERE id=-2302")
    await fail('/datenschutz')
    await db.execute("UPDATE pages SET _status='published' WHERE id=-2302")
    await submit('open')
    await mode.selectOption('disabled')
    await fail('pausieren')
    await mode.selectOption('paused')
    await submit('paused')
    await db.execute(
      "INSERT INTO courses (id,title,slug,description,location,starts_at,ends_at,capacity,status) VALUES(-2303,'Test','settings-check','Test','Test','2099-01-01','2099-01-02',10,'active')",
    )
    await db.execute(
      "INSERT INTO course_reservations (id,course_id,fingerprint) VALUES(-2304,-2303,'settings-check')",
    )
    await db.execute(
      "INSERT INTO course_payments (course_id,reservation_id,reserved_registration_id,registration_input,provider,request_id,expected_amount_cents,expected_currency,status,revision) VALUES(-2303,-2304,'settings-check','{}','paypal','settings-check',100,'EUR','requires_review',1)",
    )
    await mode.selectOption('disabled')
    await fail('Zahlungsprüfungen')
    await db.execute("UPDATE course_payments SET resolved_at='2026-01-01' WHERE course_id=-2303")
    await submit('disabled')
  } finally {
    await db.execute('DELETE FROM course_payments WHERE course_id=-2303')
    await db.execute('DELETE FROM course_reservations WHERE id=-2304')
    await db.execute('DELETE FROM courses WHERE id=-2303')
    await db.execute('DELETE FROM pages WHERE id IN (-2301,-2302)')
    await db.execute(
      "UPDATE course_settings SET mode='disabled',notification_email=NULL,worker_heartbeat_at=NULL,worker_payments_at=NULL,worker_drain_at=NULL,worker_notifications_at=NULL",
    )
    if (smtp)
      await db.execute({
        sql: 'UPDATE site_settings SET smtp_enabled=?,smtp_host=?,smtp_from_email=?',
        args: [smtp.smtp_enabled, smtp.smtp_host, smtp.smtp_from_email],
      })
    db.close()
  }
})

test('shows Courses only when enabled and isolates course-only staff', async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000)
  page.setDefaultTimeout(10_000)
  const login = await page.request.post(origin + '/manage/auth/login', {
    headers,
    data: { email: testUser.email, password: testUser.password },
  })
  expect(login.ok()).toBe(true)
  await page.goto(origin + '/manage')
  await page.getByRole('button', { name: 'Nur essenziell' }).click()
  await expect(page.getByRole('navigation', { name: 'Redaktionsnavigation' })).toBeVisible()
  await expect(page.locator('a[href="/manage/courses"]')).toHaveCount(0)

  const setMode = async (mode: string) => {
    const response = await page.request.post(origin + '/api/globals/course-settings', {
      headers,
      data: { mode },
    })
    expect(response.ok()).toBe(true)
  }
  const viewer = await browser.newPage()
  const email = crypto.randomUUID() + '@example.test'
  const password = crypto.randomUUID()
  try {
    await page.goto(origin + '/manage/settings/courses')
    await page.locator('[name=mode]').selectOption('paused')
    await page.locator('[name=notificationEmail]').fill('staff@example.test')
    await page.locator('[name=defaultCurrency]').fill('usd')
    await page.getByRole('button', { name: 'Kurseinstellungen speichern' }).click()
    await expect(page.getByText('Kurseinstellungen gespeichert.')).toBeVisible()
    await expect(page.locator('[name=defaultCurrency]')).toHaveValue('USD')
    await expect(page.locator('[name=notificationEmail]')).toHaveValue('staff@example.test')
    await expect(page.locator('[name=paymentsEnabled]')).not.toBeChecked()
    await expect(page.getByText(/Live-Zahlungen sind gesperrt/)).toBeVisible()
    await expect(page.locator('[name=paymentEnvironment] option[value=live]')).toBeDisabled()
    await page.locator('[name=notificationEmail]').fill('')
    await page.locator('[name=defaultCurrency]').fill('EUR')
    await page.getByRole('button', { name: 'Kurseinstellungen speichern' }).click()
    await expect(page.locator('[name=defaultCurrency]')).toHaveValue('EUR')
    await page.goto(origin + '/manage/courses/payments')
    await expect(page.getByRole('heading', { name: 'Zahlungsabgleich' })).toBeVisible()
    const staffNav = page.getByRole('navigation', { name: 'Kursnavigation' })
    for (const name of ['Zahlungen','Kommunikation','Anmeldungen','Warteliste','Kurse','Kurszugänge']) {
      const link = staffNav.getByRole('link',{name,exact:true})
      await link.click()
      await expect(link).toHaveAttribute('aria-current','page')
      await staffNav.getByRole('link',{name:'Übersicht'}).click()
      await expect(staffNav.locator('a[aria-current="page"]')).toHaveText('Übersicht')
    }
    const created = await page.request.post(origin + '/api/users', {
      headers,
      data: { email, password, displayName: 'Course staff', roles: ['course-viewer'] },
    })
    expect(created.ok()).toBe(true)
    await viewer.goto(origin + '/manage/login')
    await viewer.getByRole('button', { name: 'Nur essenziell' }).click()
    await viewer.locator('[name=email]').fill(email)
    await viewer.locator('[name=password]').fill(password)
    await viewer.getByRole('button', { name: 'Anmelden' }).click()
    await expect(viewer).toHaveURL(origin + '/manage/courses')
    await expect(
      viewer.getByRole('navigation', { name: 'Redaktionsnavigation' }).getByRole('link'),
    ).toHaveCount(1)
    await expect(viewer.locator('select[name=action]')).toHaveCount(0)
    await expect(viewer.getByRole('link', { name: 'Kurs anlegen' })).toHaveCount(0)
    const navigation = viewer.getByRole('navigation', { name: 'Kursnavigation' })
    await expect(navigation.getByRole('link')).toHaveCount(4)
    await navigation.getByText('Warteliste').click()
    await expect(viewer).toHaveURL(origin + '/manage/courses/waitlist')
    await expect(navigation.locator('a[aria-current="page"]')).toHaveText('Warteliste')
    await expect(viewer.getByText('CSV herunterladen')).toHaveCount(0)
    expect(
      (
        await viewer.request.get(origin + '/manage/courses/exports/registrations.csv', { headers })
      ).status(),
    ).toBe(403)
    await viewer.goto(origin + '/manage/courses/new')
    await expect(viewer).toHaveURL(origin + '/manage/courses')
    await viewer.goto(origin + '/manage/courses/payments')
    await expect(viewer).toHaveURL(origin + '/manage/courses')
    await viewer.goto(origin + '/manage/settings/courses')
    await expect(viewer).toHaveURL(origin + '/manage/courses')
    await viewer.goto(origin + '/manage/courses/communication')
    await expect(viewer).toHaveURL(origin + '/manage/courses')
    await viewer.goto(origin + '/manage/settings')
    await expect(viewer).toHaveURL(origin + '/manage/courses')
    await page.goto(origin + '/manage/courses')
    await expect(viewer.getByText('Direkt vergebene Kurszugänge')).toHaveCount(0)
    await expect(page.locator('#einstellungen').getByText(email, { exact: true })).toBeVisible()
    await page.locator('input[name=email]').fill(email)
    await page.locator('select[name=action]').selectOption('revoke')
    await page.getByRole('button', { name: 'Zugriff ändern' }).click()
    await expect(page.getByText('Kurszugang entzogen.')).toBeVisible()
    await expect(page.locator('#einstellungen').getByText(email, { exact: true })).toHaveCount(0)
    await viewer.goto(origin + '/manage/courses')
    await expect(viewer).toHaveURL(origin + '/manage/login')
  } finally {
    await viewer.close()
    await setMode('disabled')
  }
})

test('creates, prices, archives and removes an empty course while intake stays paused', async ({
  page,
}) => {
  test.setTimeout(60_000)
  page.setDefaultTimeout(10_000)
  const login = await page.request.post(origin + '/manage/auth/login', {
    headers,
    data: { email: testUser.email, password: testUser.password },
  })
  expect(login.ok()).toBe(true)
  const setMode = async (mode: string) => {
    const response = await page.request.post(origin + '/api/globals/course-settings', {
      headers,
      data: { mode },
    })
    expect(response.ok()).toBe(true)
  }
  await setMode('paused')
  try {
    await page.goto(origin + '/manage/courses')
    await page.getByRole('button', { name: 'Nur essenziell' }).click()
    await page.getByRole('link', { name: 'Kurs anlegen' }).click()
    const title = 'Erste Hilfe 2099'
    for (const [name, value] of Object.entries({
      title,
      location: 'Berlin',
      description: 'Training',
      capacity: '10',
      registrationOpensAt: '2098-09-01T10:00',
      registrationClosesAt: '2099-01-02T10:00',
      startsAt: '2099-01-03T10:00',
      endsAt: '2099-01-03T12:00',
    }))
      await page.locator('form [name=' + name + ']').fill(value)
    const save = page.getByRole('button', { name: 'Kurs speichern' })
    await save.click()
    await expect(page.getByRole('heading', { name: title })).toBeVisible()
    await expect(page.getByText('Entwurf', { exact: true })).toBeVisible()
    await page.getByRole('link', { name: 'Bearbeiten' }).click()
    await expect(page.locator('[name=startsAt]')).toHaveValue('2099-01-03T10:00')
    await page.locator('[name=status]').selectOption('active')
    await page.locator('[name=pricingType]').selectOption('paid')
    await page.locator('[name=feeAmount]').fill('0')
    await save.click()
    await expect(page.getByRole('alert').filter({ hasText: 'Kursgebühr' })).toBeVisible()
    await expect(page.locator('[name=pricingType]')).toHaveValue('paid')
    await page.locator('[name=feeAmount]').fill('17,50')
    await save.click()
    await expect(page.getByText('17,50 EUR')).toBeVisible()
    for (const name of ['Kurs schließen', 'Kurs löschen']) {
      const button = page.getByRole('button', { name })
      await page.locator('form').filter({ has: button }).getByRole('checkbox').check()
      await button.click()
      if (name === 'Kurs schließen')
        await expect(page.getByText('Archiviert', { exact: true })).toBeVisible()
    }
    await expect(page).toHaveURL(origin + '/manage/courses')
    await expect(page.getByText(title)).toHaveCount(0)
  } finally {
    await setMode('disabled')
  }
})

test('registers, confirms via the private mail queue and reviews a free place', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000)
  const url = process.env.TRUSTRED_E2E_DATABASE_URL
  if (!url?.startsWith('file:') || !url.includes('/trustred-playwright-')) {
    throw new Error('Registration fixtures require the isolated Playwright database')
  }
  const db = createClient({ url })
  const visitor = await browser.newPage()
  const email = crypto.randomUUID() + '@example.test'
  const slug = 'anmeldung-' + crypto.randomUUID()
  const settings = origin + '/api/globals/course-settings'
  try {
    expect(
      (
        await page.request.post(origin + '/manage/auth/login', {
          headers,
          data: { email: testUser.email, password: testUser.password },
        })
      ).ok(),
    ).toBe(true)
    await visitor.goto(origin + '/kurse')
    await expect(visitor.getByRole('heading', { name: 'Kurse', exact: true })).toHaveCount(0)
    await expect(visitor.locator('header a[href="/kurse"]')).toHaveCount(0)
    for (const path of [
      '/api/registrations/paypal/return?state=old&token=old',
      '/api/registrations/paypal/cancel?state=old&token=old',
      '/api/registrations/confirm?token=old',
    ]) {
      const legacy = await visitor.request.get(origin + path, { maxRedirects: 0 })
      expect(legacy.status()).toBe(404)
    }
    const data = { mode: 'paused' }
    expect((await page.request.post(settings, { data })).status()).toBe(403)
    expect(
      (
        await page.request.post(settings, { headers: { origin: 'https://localhost:3000' }, data })
      ).status(),
    ).toBe(403)
    expect((await page.request.post(settings, { headers, data })).ok()).toBe(true)
    const legalPages = [
      ['impressum', 'Impressum'],
      ['datenschutz', 'Datenschutz'],
    ] as const
    for (const [slug, title] of legalPages) {
      const published = await page.request.post(origin + '/api/pages', {
        headers,
        data: {
          title,
          slug,
          showInNavigation: false,
          _status: 'published',
          layout: [
            {
              blockType: 'banner',
              title,
              text: 'Testinhalt für ' + title,
              primaryLabel: 'Kursangebot',
              primaryHref: '/kurse',
            },
          ],
        },
      })
      expect(published.ok()).toBe(true)
    }
    // Only the disposable Playwright DB simulates open mode before the worker exists.
    const { rows } = await db.execute({
      sql: "INSERT INTO courses (title, slug, description, location, starts_at, ends_at, capacity, status) VALUES ('Erste Hilfe', ?, 'Test', 'Berlin', '2099-01-03T10:00:00.000Z', '2099-01-03T12:00:00.000Z', 1, 'active') RETURNING id",
      args: [slug],
    })
    await db.execute(
      "UPDATE site_settings SET smtp_enabled=1,smtp_host='localhost',smtp_from_email='staff@example.test'",
    )
    await db.execute(
      "UPDATE course_settings SET mode='open',worker_heartbeat_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),worker_drain_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),worker_payments_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),worker_notifications_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')",
    )
    await visitor.setViewportSize({ width: 375, height: 812 })
    await visitor.goto(origin + '/kurse')
    await visitor.getByRole('button', { name: 'Nur essenziell' }).click()
    await expect(visitor.getByRole('heading', { name: 'Kurse', exact: true })).toBeVisible()
    const fits = () =>
      visitor.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    expect(await fits()).toBe(true)
    const card = visitor.getByRole('link', { name: /Kurs ansehen.*Erste Hilfe/ })
    await card.focus()
    await visitor.keyboard.press('Enter')
    await expect(visitor.getByRole('heading', { name: 'Erste Hilfe' })).toBeVisible()
    expect(await fits()).toBe(true)
    await visitor.getByRole('link', { name: 'Jetzt anmelden' }).click()
    const form = visitor.locator('form[action="/kurse/aktion/create"]')
    for (const label of [
      'Vorname',
      'Nachname',
      'Straße',
      'Hausnummer',
      'Postleitzahl',
      'Ort',
      'E-Mail-Adresse',
    ]) {
      await expect(form.getByRole('textbox', { name: label, exact: true })).toHaveAttribute(
        'required',
        '',
      )
    }
    await expect(form.getByLabel('Telefon (optional)')).not.toHaveAttribute('required')
    const privacy = form.getByRole('link', { name: 'Datenschutzerklärung' })
    await expect(privacy).toHaveAttribute('href', '/datenschutz')
    await privacy.focus()
    // WebKit on macOS uses Option-Tab for full keyboard navigation.
    const fullTab = browser.browserType().name() === 'webkit' && process.platform === 'darwin'
    await visitor.keyboard.press(fullTab ? 'Alt+Tab' : 'Tab')
    await expect(form.getByRole('checkbox', { name: /Ich willige/ })).toBeFocused()
    const footer = visitor.getByRole('contentinfo')
    for (const [slug, title] of legalPages) {
      const link = footer.getByRole('link', { name: title, exact: true })
      await expect(link).toHaveAttribute('href', '/' + slug)
      const content = await visitor.request.get(origin + '/' + slug)
      expect(content.ok()).toBe(true)
      expect(await content.text()).toContain('Testinhalt für ' + title)
    }
    await expect(visitor.getByRole('checkbox', { name: /Ich willige/ })).toHaveAttribute(
      'required',
      '',
    )
    expect(await fits()).toBe(true)
    await visitor.setViewportSize({ width: 1280, height: 800 })
    const nav = visitor.getByRole('navigation', { name: 'Hauptnavigation', exact: true })
    const courses = nav.getByRole('link', { name: 'Kurse', exact: true })
    if (!(await courses.isVisible())) await nav.locator('summary').click()
    await expect(courses).toHaveAttribute('href', '/kurse')
    await expect(courses).toBeVisible()
    expect(await fits()).toBe(true)
    for (const [name, value] of Object.entries({
      email,
      firstName: 'Erika',
      lastName: 'Muster',
      street: 'Testweg',
      houseNumber: '1',
      postalCode: '10115',
      city: 'Berlin',
    })) {
      await visitor.locator('form [name=' + name + ']').fill(value)
    }
    await visitor.locator('[name=consentAccepted]').check()
    await visitor.getByRole('button', { name: 'Anmeldung absenden' }).click()
    await expect(visitor.getByText(/Bitte prüfe dein Postfach/)).toBeVisible()
    const queued = await db.execute({
      sql: "SELECT text FROM course_email_outbox WHERE recipient_email=? AND template_key='double_opt_in_confirmation' AND status='queued'",
      args: [email],
    })
    expect(queued.rows.length).toBe(1)
    const link = String(queued.rows[0].text).split('\n').at(-1)!
    if (!link.startsWith(origin + '/kurse/bestaetigen#'))
      throw new Error('Missing local confirmation link')
    expect((await page.request.post(settings, { headers, data })).ok()).toBe(true)
    const resend = async (address: string) => {
      const response = await visitor.request.post(origin + '/kurse/aktion/resend', {
        headers,
        form: { courseId: String(rows[0].id), email: address },
      })
      expect(response.status()).toBe(200)
      return response.text()
    }
    await db.execute({
      sql: "UPDATE course_registrations SET double_opt_in_requested_at='2000-01-01T00:00:00.000Z' WHERE email=?",
      args: [email],
    })
    expect(await resend(email)).toBe(await resend('unknown@example.test'))
    const rotated = await db.execute({
      sql: "SELECT text FROM course_email_outbox WHERE recipient_email=? AND template_key='double_opt_in_confirmation' AND status='queued'",
      args: [email],
    })
    expect(rotated.rows.length).toBe(1)
    const replacement = String(rotated.rows[0].text).split('\n').at(-1)!
    if (!replacement.startsWith(origin + '/kurse/bestaetigen#') || replacement === link)
      throw new Error('Expected a new local confirmation link')
    const outcome = await visitor.goto(origin + '/kurse/zahlung/erfolg')
    expect(outcome?.headers()['cache-control']).toContain('no-store')
    await expect(visitor.getByText(/Zahlungsstatus ist hier nicht verfügbar/)).toBeVisible()
    await visitor.goto(link)
    await visitor.getByRole('button', { name: 'Anmeldung bestätigen' }).click()
    await expect(
      visitor.getByRole('alert').filter({ hasText: /ungültig oder abgelaufen/ }),
    ).toBeFocused()
    await visitor.getByRole('link', { name: 'Bestätigungslink erneut anfordern' }).click()
    await expect(visitor.locator('form [name=email]')).toBeVisible()
    const confirmationRequest = visitor.waitForRequest(
      (req) => req.isNavigationRequest() && req.url().startsWith(origin + '/kurse/bestaetigen'),
    )
    await visitor.goto(replacement)
    expect((await confirmationRequest).url()).toBe(origin + '/kurse/bestaetigen')
    await expect(visitor.locator('[name=token]')).toHaveCount(0)
    await visitor.getByRole('button', { name: 'Anmeldung bestätigen' }).click()
    await expect(visitor.getByText(/Deine E-Mail-Adresse ist bestätigt/)).toBeFocused()
    await expect(visitor).toHaveURL(origin + '/kurse/bestaetigen')
    await page.goto(origin + '/manage/courses/' + rows[0].id)
    await page.getByRole('button', { name: 'Nur essenziell' }).click()
    await page.getByRole('link', { name: /Anmeldungen prüfen/ }).click()
    await expect(page.locator('strong').filter({ hasText: 'Prüfung ausstehend' })).toBeVisible()
    await page.locator('[name=decision]').selectOption('approve')
    await page.locator('[name=adminMessage]').fill('Willkommen')
    await page.locator('[name=internalNotes]').fill('Private Testnotiz')
    await page.getByRole('button', { name: 'Entscheidung speichern' }).click()
    await expect(page.getByText('Entscheidung gespeichert.')).toBeVisible()
    await expect(page.locator('strong').filter({ hasText: 'Zugesagt' })).toBeVisible()
    const downloading = page.waitForEvent('download')
    await page.getByText('CSV herunterladen').click()
    const download = await downloading
    expect(download.suggestedFilename()).toMatch(/^registrations-.*\.csv$/)
    const csv = await readFile(await download.path(), 'utf8')
    expect(csv).toContain(email)
    expect(csv).not.toContain('Private Testnotiz')
    const listURL = new URL(page.url())
    await page.getByRole('link', { name: 'Erika Muster' }).click()
    await expect(page.getByText(/Per E-Mail-Link bestätigt/)).toBeVisible({ timeout: 15000 })
    await expect(page.getByRole('heading', { name: 'Verlauf der Anmeldung' })).toBeVisible()
    await expect(page.getByText(/Interne Notiz · Private Testnotiz/).first()).toBeVisible()
    await page.getByText('Zurück zur Übersicht').click()
    await expect(page).toHaveURL(new RegExp('courseId=' + listURL.searchParams.get('courseId')))
    const approved = await db.execute({
      sql: "SELECT text FROM course_email_outbox WHERE recipient_email=? AND template_key='approved'",
      args: [email],
    })
    expect(approved.rows.length).toBe(1)
    expect(approved.rows[0].text).toContain('Willkommen')
    expect(approved.rows[0].text).not.toContain('Private Testnotiz')
    await db.execute({
      sql: "UPDATE course_email_outbox SET status='failed', attempt=6, failed_at=updated_at WHERE recipient_email=? AND template_key='approved'",
      args: [email],
    })
    await db.execute('UPDATE course_settings SET worker_heartbeat_at=NULL,worker_drain_at=NULL')
    await page.goto(origin + '/manage/courses')
    await page.getByRole('link', { name: 'Versand und Kursdienst' }).click()
    const workerAlert = page.getByRole('alert').filter({ hasText: 'Bitte prüfe den Kursdienst' })
    await expect(workerAlert).toContainText('Lebenszeichen')
    await expect(workerAlert).toContainText('Versandlauf')
    await expect(page.getByText(/6 Versuche/)).toBeVisible()
    await expect(page.getByText(email)).toHaveCount(0)
    await page.getByRole('checkbox', { name: /Ursache geprüft/ }).check()
    await page.getByRole('button', { name: 'Erneut versuchen' }).click()
    await expect(page.getByText('E-Mail erneut zum Versand vorgemerkt.')).toBeVisible()
    await expect(page.getByText(/6 Versuche/)).toHaveCount(0)
  } finally {
    await visitor.close()
    db.close()
  }
})
