import { expect, test } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

import { buildInstaller } from '../../deploy/package'

test('prepares an offline install for one approved image', async ({ page }, info) => {
  const release = {
    image: 'synitio/trustred-cms',
    digest: 'sha256:' + 'b'.repeat(64),
    commit: 'a'.repeat(40),
    acceptance: 'fixture',
    promotionRun: '1',
    alias: 'latest',
    workerSmoke: 'passed',
    importSmoke: 'passed',
  }
  for (const change of [
    { digest: 'latest' },
    { acceptance: '' },
    { workerSmoke: 'failed' },
    { commit: 'other' },
  ]) {
    expect(() => buildInstaller({ ...release, ...change }, release.commit)).toThrow()
  }
  mkdirSync(info.outputDir, { recursive: true })
  const file = info.outputPath('Start-TrustRed.html')
  writeFileSync(file, buildInstaller(release, release.commit))
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto(pathToFileURL(file).href)
  const host = page.locator('#host')
  for (const invalid of ['https://site.test', 'site.test;id', 'site.test:123', '127.0.0.1']) {
    await host.fill(invalid)
    await page.locator('#prepare').click()
    await expect(page.getByRole('alert')).toBeVisible()
  }
  await host.fill('WWW.Example.org')
  await page.locator('#zone').selectOption('Europe/Berlin')
  await page.locator('#prepare').click()
  await expect(page.locator('#open')).toHaveAttribute('href', 'https://www.example.org/setup')
  const code = await page.locator('#code').inputValue()
  expect(/^[a-f0-9]{32}$/.test(code)).toBe(true)
  const script = await page.locator('#script').inputValue()
  expect(script.includes(code)).toBe(false)
  expect(script.startsWith('#!/bin/bash\n')).toBe(true)
  expect(Buffer.byteLength(script)).toBeLessThan(32768)
  expect(script).not.toContain('@@')
  expect(script).toContain('SETUP_TOKEN_SHA256=' + createHash('sha256').update(code).digest('hex'))
  expect(script).toContain('TRUSTRED_IMAGE=' + release.image + '@' + release.digest)
  expect(script).toContain('SITE_HOST=www.example.org\nSITE_TIMEZONE=Europe/Berlin')
  expect(spawnSync('bash', ['-n'], { input: script }).status).toBe(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  const download = page.waitForEvent('download')
  await page.locator('#download').click()
  expect(readFileSync(await (await download).path(), 'utf8')).toBe(script)
})

test('the source preview cannot distribute an unapproved installation', async ({ page }) => {
  await page.goto(pathToFileURL('deploy/installer.html').href)
  await page.locator('#host').fill('www.example.org')
  await page.locator('#prepare').click()
  await expect(page.locator('#first')).toContainText('Vorschau')
  await expect(page.locator('#code')).toHaveValue('')
  await expect(page.locator('#script')).toHaveValue('')
  await expect(page.locator('#download')).toBeHidden()
  await expect(page.locator('#open')).toBeHidden()
})
