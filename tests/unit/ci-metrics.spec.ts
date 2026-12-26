import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const workflow = readFileSync('.github/workflows/ci-main.yml', 'utf8')
const step = (name: string) => workflow.split(`- &${name}\n`)[1].split('\n\n')[0]
const start = step('start_metrics')
const report = step('report_metrics')

it('measures all three CI jobs even when a check fails', () => {
  expect(workflow.match(/steps:\n      - [*&]start_metrics/g)).toHaveLength(3)
  expect(workflow.match(/- [*&]report_metrics/g)).toHaveLength(3)
  expect(report).toContain('if: always()')
  for (const script of [start, report]) expect(script).toContain('continue-on-error: true')
})

it('reports busy CPU seconds across cores, peak used memory and elapsed seconds', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-metrics-'))
  const summary = join(dir, 'summary')
  const proc = join(dir, 'proc')
  const run = (step: string, setup = '', finish = '') => {
    const script = step.split('run: |\n')[1].replaceAll('/proc/', '"$RUNNER_TEMP/proc"/')
    return spawnSync('/bin/bash', ['-eo', 'pipefail', '-c', [setup, script, finish].join('\n')], {
      env: {
        NODE_ENV: 'test',
        PATH: '/usr/bin:/bin',
        RUNNER_TEMP: dir,
        GITHUB_JOB: 'docker',
        GITHUB_STEP_SUMMARY: summary,
      },
      encoding: 'utf8',
      timeout: 5000,
    })
  }
  try {
    mkdirSync(proc)
    writeFileSync(summary, 'Existing content\n')
    writeFileSync(join(proc, 'uptime'), '100.25 90\n')
    writeFileSync(join(proc, 'stat'), 'cpu 100 20 30 400 50 6 7 8 9 10\n')
    writeFileSync(join(proc, 'meminfo'), 'MemTotal: 8192 kB\nMemAvailable: 2048 kB\n')
    // Let the background sampler record a lower second value without a real delay.
    const result = run(
      start,
      `sleep() {
      if [[ -e second ]]; then touch stop; return; fi
      touch second
      printf 'MemTotal: 8192 kB\\nMemAvailable: 4096 kB\\n' > "$RUNNER_TEMP/proc/meminfo"
    }`,
      'wait',
    )
    expect(result.status, result.stderr).toBe(0)
    expect(readFileSync(join(dir, 'ci-metrics/ram'), 'utf8')).toBe('6144\n4096\n')
    rmSync(join(dir, 'ci-metrics/stop'))
    writeFileSync(join(proc, 'uptime'), '102.75 150\n')
    // 1,000 busy ticks. Idle, iowait, steal, guest and per-core rows must be excluded.
    writeFileSync(
      join(proc, 'stat'),
      'cpu 800 70 230 800 90 26 37 40 60 20\ncpu0 300 0 0 0 0 0 0\n',
    )
    const end = run(report, 'getconf() { echo 250; }')
    expect(end.status, end.stderr).toBe(0)
    expect(existsSync(join(dir, 'ci-metrics/stop'))).toBe(true)
    expect(end.stdout).toContain('| docker | 4.00 | 6.0 | 2.50 |')
    expect(readFileSync(summary, 'utf8')).toBe('Existing content\n' + end.stdout)

    writeFileSync(join(dir, 'ci-metrics/ram'), '')
    const incomplete = run(report)
    expect(incomplete.status).toBe(1)
    expect(incomplete.stderr).toContain('::warning::Incomplete runner measurements')
    expect(readFileSync(summary, 'utf8')).toBe('Existing content\n' + end.stdout)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
