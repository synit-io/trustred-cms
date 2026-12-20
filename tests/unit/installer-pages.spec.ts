// @vitest-environment node
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { buildPages } from '../../website/build'

it('builds the public Markdown catalogue and links to the German guides without copying private notes', () => {
  const out = mkdtempSync(join(tmpdir(), 'trustred-site-'))
  try {
    buildPages(out)
    const files = readdirSync(out, { recursive: true, encoding: 'utf8' })
    const html = files
      .filter((f) => f.endsWith('.html'))
      .map((f) => readFileSync(join(out, f), 'utf8'))
    expect(html.length).toBeGreaterThanOrEqual(20)
    const installer = readFileSync('deploy/installer.html', 'utf8')
    expect(installer).toContain('<html lang="de">')
    expect(installer).toContain('Installation vorbereiten')
    expect(installer).toContain('Serveranweisungen kopieren')
    for (const page of html) {
      expect(page).toContain('https://www.synit.io/products/trustred')
      expect(page).toContain('<html lang="de">')
      expect(page).toContain('Zum Inhalt')
      expect(page).toContain('Entwicklung und Betreuung durch')
      expect(page).not.toContain('CMS_STABILIZATION')
      expect(page).not.toContain('{{root}}')
    }
    expect(files.some((f) => f.endsWith('.md'))).toBe(false)
    expect(readFileSync(join(out, 'download/index.html'), 'utf8')).toContain(
      'download="Start-TrustRed.html"',
    )
    expect(readFileSync(join(out, 'docs/quickstart/index.html'), 'utf8')).toContain(
      '../../docs/deployment/index.html#aktualisierungen',
    )
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
})

it('builds on documentation changes, promotion and manual retry', () => {
  const promote = readFileSync('.github/workflows/promote.yml', 'utf8')
  expect(promote).toMatch(/publish-installer:\s+needs: promote/)
  expect(promote).toContain('uses: ./.github/workflows/pages.yml')
  const pages = readFileSync('.github/workflows/pages.yml', 'utf8')
  expect(pages).toContain('workflow_dispatch:')
  expect(pages).toContain('website/**')
  expect(pages).toContain('npm run pages:build')
  expect(pages).toContain('path: out/pages')
  expect(pages).toContain('actions/deploy-pages@')
})

it.each([
  'valid',
  'stale',
  'wrong-run',
  'failed',
  'wrong-file',
  'refresh',
  'bad-hash',
  'first-push',
])('checks %s release before publishing public files', (mode) => {
  const cwd = mkdtempSync(join(tmpdir(), 'pages-test-'))
  try {
    cpSync('deploy', join(cwd, 'deploy'), { recursive: true })
    const dir = join(cwd, 'out/pages')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'index.html'), 'Site')
    const digest = 'sha256:' + 'b'.repeat(64)
    const commit = 'a'.repeat(40)
    const html = 'synitio/trustred-cms@' + digest
    writeFileSync(join(cwd, 'Start-TrustRed.html'), mode === 'wrong-file' ? 'preview' : html)
    writeFileSync(
      join(cwd, 'release.json'),
      JSON.stringify({
        image: 'synitio/trustred-cms',
        digest,
        commit,
        promotionRun: '42',
        alias: 'latest',
        workerSmoke: 'passed',
        importSmoke: 'passed',
        acceptance: 'private-evidence',
      }),
    )
    const result = spawnSync(
      '/bin/bash',
      [
        '-c',
        `
      curl() {
        if [[ "$*" == *SHA256SUMS ]]; then
          shasum -a 256 Start-TrustRed.html > "$RUNNER_TEMP/checksums"
          echo '${mode === 'first-push' ? '404' : '200'}'
        else
          cp Start-TrustRed.html "$RUNNER_TEMP/installer-release/"
          ${mode === 'bad-hash' ? 'echo tampered >> "$RUNNER_TEMP/installer-release/Start-TrustRed.html"' : ':'}
        fi
      }
      gh() {
        case "$2" in
          */workflows/promote.yml/runs*) echo 42 ;;
          */jobs*) echo '{"jobs":[{"name":"promote","conclusion":"${mode === 'failed' ? 'failure' : 'success'}","run_attempt":2}]}' ;;
          */runs/42) echo '{"path":".github/workflows/${mode === 'wrong-run' ? 'ci-main' : 'promote'}.yml","event":"workflow_dispatch","head_branch":"main","head_sha":"${commit}"}' ;;
          download)
            [[ "$*" == "run download 42 --name release-${commit}-2 --dir $RUNNER_TEMP/installer-release" ]] || return 1
            mkdir "$7"
            cp release.json Start-TrustRed.html "$7/" ;;
          *) return 1 ;;
        esac
      }
      docker() { echo 'Digest: ${mode === 'stale' ? 'other' : digest}'; }
      source deploy/pages.sh
    `,
      ],
      {
        cwd,
        encoding: 'utf8',
        env: {
          NODE_ENV: 'test',
          PATH: '/usr/bin:/bin',
          RUNNER_TEMP: cwd,
          GITHUB_REPOSITORY: 'example/cms',
          GITHUB_EVENT_NAME: ['refresh', 'bad-hash', 'first-push'].includes(mode)
            ? 'push'
            : 'workflow_dispatch',
          PROMOTION_RUN: mode === 'first-push' ? '999' : '42',
        },
      },
    )
    if (!['valid', 'refresh', 'first-push'].includes(mode)) {
      expect(result.status).not.toBe(0)
      expect(readdirSync(dir)).toEqual(['index.html'])
      return
    }
    expect(result.status, result.stderr).toBe(0)
    expect(readdirSync(dir).sort()).toEqual([
      'SHA256SUMS',
      'Start-TrustRed.html',
      'Start-TrustRed.zip',
      'index.html',
    ])
    expect(
      spawnSync('unzip', ['-p', 'Start-TrustRed.zip'], { cwd: dir, encoding: 'utf8' }).stdout,
    ).toBe(html)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
