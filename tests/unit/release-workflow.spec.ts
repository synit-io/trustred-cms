// @vitest-environment node
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  copyFileSync,
  mkdirSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { it, expect } from 'vitest'

const workflow = readFileSync('.github/workflows/ci-main.yml', 'utf8')
const scope = workflow.split('id: scope')[1].split('      - name: Setup Node')[0]

it('limits reduced checks to documentation-only pull requests', () => {
  expect(scope).toContain("if: github.event_name == 'pull_request'")
  expect(scope).toContain('git diff --quiet --no-renames "$BASE_SHA" HEAD -- .')
  expect(workflow).toContain("if: needs.check.outputs.docs_only != 'true'")
  expect(workflow).toContain('needs: e2e')
  expect(workflow).toContain('npm run test:int -- tests/unit/installer-pages.spec.ts')
})

it.each([
  ['README.md', true],
  ['docs/DEVELOPMENT.md', true],
  ['website/docs/DEVELOPMENT.md', true],
  ['website/build.ts', false],
  ['src/README.md', false],
  ['.github/workflows/ci-main.yml', false],
  ['docs/design.md\nother.ts', false],
] as const)('checks the CI path filters for %s', (file, docsOnly) => {
  const cwd = mkdtempSync(join(tmpdir(), 'ci-scope-'))
  try {
    // Apply the workflow's Git pathspecs to a mixed working tree without creating commits.
    mkdirSync(dirname(join(cwd, file)), { recursive: true })
    writeFileSync(join(cwd, file), '')
    writeFileSync(join(cwd, 'CHANGELOG.md'), '')
    const filters = scope.split('HEAD -- ')[1].split('; then')[0]
    const result = spawnSync(
      '/bin/bash',
      ['-ec', `git init -q && git ls-files --others -- ${filters}`],
      {
        cwd,
        encoding: 'utf8',
      },
    )
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout === '').toBe(docsOnly)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

const gate = workflow
  .split('      - name: Verify release reference')[1]
  .split('      - name: Login')[0]
  .split('run: |')[1]
  .replace('>> "$GITHUB_OUTPUT"', '>&1')

it.each([
  ['push', 'refs/heads/main', 'true', 'current', 'current', 0, false],
  ['pull_request', 'refs/heads/main', 'true', 'current', 'current', 0, false],
  ['workflow_dispatch', 'refs/heads/feature', 'true', 'current', 'current', 0, false],
  ['workflow_dispatch', 'refs/heads/main', 'false', 'current', 'current', 0, false],
  ['workflow_dispatch', 'refs/heads/main', '', 'current', 'current', 0, false],
  ['workflow_dispatch', 'refs/heads/main', 'true', 'other', 'current', 1, false],
  ['workflow_dispatch', 'refs/heads/main', 'true', 'current', 'newer', 1, false],
  ['workflow_dispatch', 'refs/heads/main', 'true', 'current', 'current', 0, true],
] as const)(
  'checks %s %s publish=%s checkout=%s main=%s',
  (event, ref, publish, head, main, status, allow) => {
    const result = spawnSync(
      '/bin/bash',
      [
        '-c',
        `
    git() {
      case "$*" in
        'rev-parse HEAD') echo "$HEAD_SHA" ;;
        'ls-remote --exit-code origin refs/heads/main') printf '%s\\trefs/heads/main\\n' "$MAIN_SHA" ;;
        *) return 2 ;;
      esac
    }
    ${gate}`,
      ],
      {
        env: {
          PATH: '/nonexistent',
          NODE_ENV: 'test',
          GITHUB_EVENT_NAME: event,
          GITHUB_REF: ref,
          PUBLISH: publish,
          GITHUB_SHA: 'current',
          HEAD_SHA: head,
          MAIN_SHA: main,
        },
        encoding: 'utf8',
      },
    )
    expect(result.status, result.stderr).toBe(status)
    expect(result.stdout.trim()).toBe(allow ? 'publish=true' : '')
  },
)

it('separates candidate publication from a protected production dispatch', () => {
  const promote = readFileSync('.github/workflows/promote.yml', 'utf8')
  expect(workflow).toContain(
    "steps.release.outputs.publish == 'true'\n        uses: docker/login-action",
  )
  expect(workflow).toContain(
    "if: steps.release.outputs.publish == 'true'\n        run: bash .github/rolling-release.sh candidate",
  )
  expect(workflow).toContain('type: boolean\n        default: false')
  expect(workflow).toContain('PUBLISH: ${{ inputs.publish }}')
  expect(workflow.match(/docker build /g)).toHaveLength(1)
  const transfer = workflow.indexOf('bash tests/docker/course-transfer.sh')
  expect(transfer).toBeGreaterThan(workflow.indexOf('docker build '))
  expect(transfer).toBeLessThan(workflow.indexOf('docker/login-action'))
  expect(workflow).not.toContain('rolling-release.sh promote')
  expect(promote).toContain(
    "if: github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main'",
  )
  expect(promote).toContain('environment: production')
  expect(promote).not.toContain('docker build')
  expect(promote).not.toContain('exporter_commit')
  expect(promote).toContain('rolling-release.sh verify')
  expect(promote.indexOf('rolling-release.sh verify')).toBeLessThan(
    promote.indexOf('docker/login-action'),
  )
  expect(promote).toContain('rolling-release.sh promote')
  expect(promote.indexOf('actions/upload-artifact')).toBeGreaterThan(
    promote.indexOf('rolling-release.sh promote'),
  )
  expect(promote).toContain('Start-TrustRed.html')
})

const script = readFileSync('.github/rolling-release.sh', 'utf8')
const commit = 'a'.repeat(40)
const digest = 'sha256:' + 'b'.repeat(64)

it.each([
  'same',
  'missing',
  'mismatch',
  'wrong-run',
  'missing-import',
  'stale',
  'wrong-digest',
  'no-evidence',
  'retagged',
  'alias-mismatch',
  'broken-installer',
])('publishes a candidate and verifies promotion with %s', (mode) => {
  const cwd = mkdtempSync(join(tmpdir(), 'rolling-'))
  cpSync('deploy', join(cwd, 'deploy'), { recursive: true })
  if (mode === 'broken-installer')
    writeFileSync(join(cwd, 'deploy/installer.html'), '<html></html>')
  mkdirSync(join(cwd, 'scripts'))
  copyFileSync('scripts/course-schema.ts', join(cwd, 'scripts/course-schema.ts'))
  const run = (stage: string) =>
    spawnSync(
      '/bin/bash',
      [
        '-c',
        `
 git() {
   if [[ "$1" == rev-parse ]]; then echo "$GITHUB_SHA"
   elif [[ "$MODE" == stale && "$STAGE" == promote ]]; then echo newer
   else echo "$GITHUB_SHA refs/heads/main"; fi
 }
 gh() {
   if [[ "$1" == api ]]; then
     echo '{"path":".github/workflows/ci-main.yml","event":"workflow_dispatch","head_branch":"main","head_sha":"${commit}","conclusion":"success","run_attempt":1}'
   else
     [[ "$*" == "run download 42 --name candidate-42-1 --dir $RUNNER_TEMP/verified" ]] || return 1
     mkdir verified
     cp candidate.json verified/
     if [[ "$MODE" == missing-import ]]; then jq 'del(.importSmoke)' candidate.json > verified/candidate.json; fi
     if [[ "$MODE" == wrong-run ]]; then sed 's/"42"/"41"/' candidate.json > verified/candidate.json; fi
   fi
 }
 docker() {
   echo "$*" >&2
   case "$1 $2" in
     "tag "*) ;;
     "push "*) echo "tag: digest: ${digest} size: 2" ;;
     "buildx imagetools")
       if [[ "$3" == create ]]; then return 0; fi
       if [[ "$MODE" == missing ]]; then return 0; fi
       if [[ "$MODE" == mismatch || ( "$MODE" == retagged && "$STAGE" == promote ) || ( "$MODE" == alias-mismatch && "$4" == *:latest ) ]]; then
         echo 'Digest: sha256:${'d'.repeat(64)}'
       else echo 'Digest: ${digest}'; fi ;;
     *) return 1 ;;
   esac
 }
 ${script}`,
        'release',
        stage,
      ],
      {
        cwd,
        encoding: 'utf8',
        env: {
          NODE_ENV: 'test',
          PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
          MODE: mode,
          STAGE: stage,
          GITHUB_EVENT_NAME: 'workflow_dispatch',
          GITHUB_REF: 'refs/heads/main',
          GITHUB_SHA: commit,
          GITHUB_RUN_ID: stage === 'candidate' ? '42' : '43',
          GITHUB_RUN_ATTEMPT: '1',
          GITHUB_STEP_SUMMARY: '/dev/null',
          RUNNER_TEMP: cwd,
          GITHUB_REPOSITORY: 'example/cms',
          CANDIDATE_RUN: '42',
          ACCEPTANCE: mode === 'no-evidence' ? '' : 'review-1',
          DIGEST: mode === 'wrong-digest' ? 'sha256:' + 'f'.repeat(64) : digest,
        },
      },
    )
  try {
    const candidate = run('candidate')
    expect(candidate.stderr).not.toContain(':latest')
    if (['missing', 'mismatch'].includes(mode)) return expect(candidate.status).not.toBe(0)
    expect(candidate.status, candidate.stderr).toBe(0)
    const verify = run('verify')
    if (['wrong-run', 'missing-import', 'wrong-digest', 'no-evidence'].includes(mode))
      return expect(verify.status).not.toBe(0)
    expect(verify.status, verify.stderr).toBe(0)
    const promotion = run('promote')
    if (['stale', 'retagged', 'broken-installer'].includes(mode)) {
      if (mode === 'broken-installer')
        expect(promotion.stderr).toContain('Missing installer template markers')
      expect(existsSync(join(cwd, 'release.json'))).toBe(false)
      expect(promotion.stderr).not.toContain('imagetools create')
      expect(promotion.status).not.toBe(0)
      return
    }
    expect(promotion.stderr).toContain(
      'imagetools create --prefer-index=false --tag synitio/trustred-cms:latest synitio/trustred-cms@' +
        digest,
    )
    if (mode === 'alias-mismatch') return expect(promotion.status).not.toBe(0)
    expect(promotion.status, promotion.stderr).toBe(0)
    expect(readFileSync(join(cwd, 'Start-TrustRed.html'), 'utf8')).toContain(
      'synitio/trustred-cms@' + digest,
    )
    expect(JSON.parse(readFileSync(join(cwd, 'release.json'), 'utf8'))).toMatchObject({
      digest,
      commit,
      alias: 'latest',
      transferFormat: 1,
      importSmoke: 'passed',
      livePayments: false,
      candidateRun: '42',
      promotionRun: '43',
      acceptance: 'review-1',
    })
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
