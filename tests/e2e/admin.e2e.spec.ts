import { test, expect, Page } from '@playwright/test'
import { login } from '../helpers/login'
import { testUser } from '../helpers/seedUser'

test.describe('Admin Panel', () => {
  let page: Page

  test.beforeAll(async ({ browser }, _testInfo) => {
    const context = await browser.newContext()
    page = await context.newPage()

    await login({ page, user: testUser })
  })

  test('can navigate to dashboard', async () => {
    await page.goto('http://localhost:3000/admin')
    await expect(page).toHaveURL('http://localhost:3000/admin')
    const dashboardArtifact = page.locator('span[title="Dashboard"]').first()
    await expect(dashboardArtifact).toBeVisible()
  })

  test('can navigate to list view', async () => {
    await page.goto('http://localhost:3000/admin/collections/users')
    await expect(page).toHaveURL((url) => url.pathname === '/admin/collections/users')
    const listViewArtifact = page.locator('h1', { hasText: 'Users' }).first()
    await expect(listViewArtifact).toBeVisible()
  })

  test('can navigate to edit view', async () => {
    await page.goto('http://localhost:3000/admin/collections/users/create')
    await expect(page).toHaveURL(/\/admin\/collections\/users\/[a-zA-Z0-9-_]+/)
    const editViewArtifact = page.locator('input[name="email"]')
    await expect(editViewArtifact).toBeVisible()
  })

  test('keeps successful SMTP status redirects outside error handling', async () => {
    await page.goto('http://localhost:3000/manage/settings')
    await page.getByRole('button', { name: 'Verbindung testen' }).click()
    await expect(page).toHaveURL((url) => url.searchParams.get('status') === 'smtp_skipped')
    await expect(
      page.getByText('Es wurde keine Testmail versendet.', { exact: false }),
    ).toBeVisible()
  })
})

for (const scripting of ['disabled', 'interrupted'] as const) {
  test('posts login credentials safely with scripting ' + scripting, async ({ browser }) => {
    const page = await browser.newPage({ javaScriptEnabled: scripting !== 'disabled' })
    try {
      if (scripting === 'interrupted') await page.route('**/*.js*', (route) => route.abort())
      const origin = 'http://localhost:3000'
      await page.goto(origin + '/manage/login')
      const form = page.locator('form[action="/manage/auth/login"]')
      await expect(form).toHaveAttribute('method', 'post')
      await form.locator('[name=email]').fill(testUser.email)
      await form.locator('[name=password]').fill(testUser.password)
      const submitted: string[] = []
      await page.route('**/manage/auth/login**', async (route) => {
        const request = route.request()
        submitted.push(
          request.method() + (new URL(request.url()).search ? ' with unexpected query' : ''),
        )
        await route.continue()
      })
      await form.locator('[name=password]').press('Enter', { noWaitAfter: true })
      await expect.poll(() => page.url(), { timeout: 12000 }).toBe(origin + '/manage')
      expect(submitted).toEqual(['POST'])
    } finally {
      await page.close()
    }
  })
}

test('a normal site does not accept the disposable demo shortcut', async ({ request }) => {
  const response = await request.post('http://localhost:3000/manage/auth/login', {
    form: { demo: 'start' },
    maxRedirects: 0,
  })
  expect(response.status()).toBe(400)
  expect(response.headers()['set-cookie']).toBeUndefined()
})
