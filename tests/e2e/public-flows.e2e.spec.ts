import { createClient } from '@libsql/client'
import { expect, test } from '@playwright/test'
import { testUser } from '../helpers/seedUser'

const origin = 'http://localhost:3000'
function fixtureDatabase() {
  const url = process.env.TRUSTRED_E2E_DATABASE_URL
  if (!url?.startsWith('file:') || !url.includes('/trustred-playwright-'))
    throw new Error('Isolated Playwright DB required')
  return createClient({ url })
}

test('retains paid fields on rejection and follows only the controlled approval redirect', async ({
  page,
  browser,
}) => {
  const db = fixtureDatabase()
  const slug = 'checkout-' + crypto.randomUUID()
  const path = origin + '/kurse/' + slug + '/anmeldung'
  // Playwright's WebKit backend cannot fulfill a synthetic 303.
  const nativeRedirect = browser.browserType().name() !== 'webkit'
  const native = await browser.newPage({ javaScriptEnabled: false })
  const approval = 'https://www.sandbox.paypal.com/checkoutnow?token=TEST'
  try {
    await db.execute(
      "INSERT OR IGNORE INTO pages(title,slug,_status,show_in_navigation) VALUES('Datenschutz','datenschutz','published',0)",
    )
    await db.execute(
      "INSERT INTO site_settings(site_name) SELECT 'Test' WHERE NOT EXISTS(SELECT 1 FROM site_settings)",
    )
    await db.execute(
      "UPDATE site_settings SET smtp_enabled=1,smtp_host='localhost',smtp_from_email='staff@example.test'",
    )
    await db.execute(
      "INSERT INTO course_settings(mode) SELECT 'paused' WHERE NOT EXISTS(SELECT 1 FROM course_settings)",
    )
    await db.execute(
      "UPDATE course_settings SET mode='open',payments_enabled=1,payment_environment='sandbox',worker_heartbeat_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),worker_drain_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),worker_payments_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),worker_notifications_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')",
    )
    await db.execute({
      sql: "INSERT INTO courses(title, slug, description, location, starts_at, ends_at, capacity, status,pricing_type,fee_amount_cents,fee_currency) VALUES ('Test', ?, 'Test', 'Berlin', '2099-01-03T10:00:00.000Z', '2099-01-03T12:00:00.000Z', 2, 'active','paid',1200,'EUR')",
      args: [slug],
    })
    for (const visitor of [page, native]) {
      await visitor
        .context()
        .route(/^https:/, (route) =>
          route.request().url() === approval && route.request().method() === 'GET'
            ? route.fulfill({ contentType: 'text/html', body: 'Approved' })
            : route.abort(),
        )
      let attempts = 0
      await visitor.route('**/kurse/aktion/paypal', async (route) => {
        expect(route.request().method()).toBe('POST')
        attempts++
        if (visitor === native)
          return nativeRedirect
            ? route.fulfill({ status: 303, headers: { location: origin + '/health' } })
            : route.fulfill({ contentType: 'text/html', body: 'Submitted' })
        if (attempts === 1)
          return route.fulfill({ status: 429, contentType: 'text/plain', body: 'Limit' })
        if (attempts === 2) {
          await db.execute({
            sql: 'UPDATE courses SET fee_amount_cents=1400 WHERE slug=?',
            args: [slug],
          })
          return route.fulfill({ status: 409, headers: { 'X-Course-Refresh': '1' } })
        }
        if (attempts === 3)
          return route.fulfill({ status: 503, contentType: 'text/plain', body: 'Fehler' })
        return route.fulfill({ json: { approval } })
      })
      const response = await visitor.goto(path)
      await expect(visitor.getByText(/PayPal-Sandbox – nur Testzahlungen/)).toBeVisible()
      expect(response?.headers()['content-security-policy']).toContain(
        "form-action 'self' https://paypal.com",
      )
      if (visitor === page) await visitor.getByRole('button', { name: 'Nur essenziell' }).click()
      const submit = visitor.getByRole('button', { name: 'Weiter zu PayPal' })
      await submit.click()
      expect(attempts).toBe(0)
      for (const [name, value] of Object.entries({
        firstName: 'Eva',
        lastName: 'Test',
        street: 'Weg',
        houseNumber: '1',
        postalCode: '10115',
        city: 'Berlin',
        email: 'eva@example.test',
      }))
        await visitor.locator('[name=' + name + ']').fill(value)
      const consent = visitor.locator('[name=consentAccepted]')
      await consent.check()
      if (visitor === page) {
        await submit.evaluate((button) => {
          ;(button as HTMLButtonElement).click()
          ;(button as HTMLButtonElement).click()
        })
        const alert = visitor.getByRole('alert').filter({ hasText: /Limit|geändert|Fehler/ })
        await expect(alert).toHaveText('Limit')
        expect(attempts).toBe(1)
        await submit.click()
        await expect(alert).toContainText('geändert')
        await expect(visitor.locator('[name=amountCents]')).toHaveValue('1400')
        await expect(consent).not.toBeChecked()
        await consent.check()
        await submit.click()
        await expect(alert).toHaveText('Fehler')
        await expect(alert).toBeFocused()
        await expect(visitor.locator('[name=firstName]')).toHaveValue('Eva')
        expect(visitor.url()).toBe(path)
      }
      await submit.click()
      if (visitor === native) {
        if (nativeRedirect) await expect(visitor).toHaveURL(origin + '/health')
        else await expect(visitor.locator('body')).toContainText('Submitted')
        expect(attempts).toBe(1)
        continue
      }
      await expect(visitor).toHaveURL(approval)
      await expect(visitor.locator('body')).toContainText('Approved')
    }
  } finally {
    await native.close()
    db.close()
  }
})

test('loads optional media only after consent and keeps long menus reachable', async ({ page }) => {
  const db = fixtureDatabase()
  try {
    const slug = 'video-' + crypto.randomUUID()
    const headers = { origin }
    expect(
      (
        await page.request.post(origin + '/manage/auth/login', {
          headers,
          data: { email: testUser.email, password: testUser.password },
        })
      ).ok(),
    ).toBe(true)
    expect(
      (
        await page.request.post(origin + '/api/pages', {
          headers,
          data: {
            slug,
            title: 'Film',
            _status: 'published',
            layout: [{ blockType: 'youtube', headline: 'Testfilm', videoId: 'abcdefghijk' }],
          },
        })
      ).ok(),
    ).toBe(true)
    await db.execute(
      "UPDATE site_settings SET site_name='Freiwillige Feuerwehr der Verbandsgemeinde Großschönau und Umgebung'",
    )
    await db.execute(
      "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<30) INSERT INTO pages(title,slug,_status,show_in_navigation,navigation_order) SELECT 'Katastrophenschutz und Öffentlichkeitsarbeit '||i,'lang-'||i,'published',1,1000+i FROM n",
    )
    await db.execute(`INSERT INTO pages_breadcrumbs(_order,_parent_id,id,doc_id,url,label)
      SELECT 1,id,'long-nav-'||id,id,'/lang-1/'||slug,title FROM pages WHERE slug='lang-30'`)
    let requests = 0
    await page.context().route(/^https:/, (route) => {
      if (!route.request().url().includes('youtube')) return route.abort()
      requests++
      return route.fulfill({ contentType: 'text/html', body: 'Video' })
    })
    await page.addInitScript(() => {
      for (const key of ['getItem', 'setItem', 'removeItem'])
        Object.defineProperty(Storage.prototype, key, {
          value() {
            throw new Error('blocked')
          },
        })
    })
    await page.setViewportSize({ width: 640, height: 320 })
    await page.goto(origin + '/' + slug)
    await expect(page.getByText(/YouTube-Video ist/)).toBeVisible()
    expect(requests).toBe(0)
    await page.getByRole('button', { name: 'Alle akzeptieren', exact: true }).click()
    await page.locator('iframe[src*="youtube"]').scrollIntoViewIfNeeded()
    await expect.poll(() => requests).toBe(1)
    await page.reload()
    await expect(page.getByText(/YouTube-Video ist/)).toBeVisible()
    await page.getByRole('button', { name: 'Einstellungen', exact: true }).click()
    await page.getByRole('button', { name: 'Auswahl speichern' }).press('Enter')
    await expect(page.locator('iframe[src*="youtube"]')).toHaveCount(0)
    expect(requests).toBe(1)
    for (const width of [360, 768, 1440]) {
      await page.setViewportSize({ width, height: 720 })
      const toggle = page.locator('header summary:visible')
      await toggle.click()
      const last = page.locator('header details[open] a[href="/lang-1/lang-30"]')
      await last.focus()
      await expect(last).toBeFocused()
      await expect(last).toBeInViewport()
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true)
      await toggle.click()
    }
  } finally {
    db.close()
  }
})

test('keeps consent actions reachable at a short 2x viewport with touch and keyboard', async ({
  browser,
}) => {
  const visitor = await browser.newPage({
    hasTouch: true,
    viewport: { width: 640, height: 320 },
    deviceScaleFactor: 2,
  })
  try {
    await visitor.goto(origin)
    for (const mode of ['touch', 'keyboard']) {
      const dialog = visitor.getByRole('dialog', { name: 'Cookie-Einstellungen', exact: true })
      const activate = async (name: string, modal = false) => {
        const button = (modal ? dialog : visitor).getByRole('button', { name, exact: true })
        if (mode === 'touch') await button.tap()
        else await button.press('Enter')
      }
      if (mode === 'touch') await activate('Einstellungen')
      else await activate('Cookie-Einstellungen öffnen')
      for (const action of ['Nur essenziell', 'Alle akzeptieren', 'Auswahl speichern']) {
        await expect(dialog).toBeVisible()
        await activate(action, true)
        await expect(dialog).toBeHidden()
        if (action !== 'Auswahl speichern') await activate('Cookie-Einstellungen öffnen')
      }
    }
  } finally {
    await visitor.close()
  }
})
