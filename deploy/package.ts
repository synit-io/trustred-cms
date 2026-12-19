import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const asset = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8')

export function buildInstaller(record: Record<string, unknown>, commit: string) {
  if (
    !/^[0-9a-f]{40}$/.test(commit) ||
    record.commit !== commit ||
    record.image !== 'synitio/trustred-cms' ||
    typeof record.digest !== 'string' ||
    !/^sha256:[0-9a-f]{64}$/.test(record.digest) ||
    record.alias !== 'latest' ||
    !record.promotionRun ||
    !record.acceptance ||
    record.workerSmoke !== 'passed' ||
    record.importSmoke !== 'passed'
  ) {
    throw new Error('Expected the verified production release for this CMS commit.')
  }

  const script = asset('install.sh')
    .replace('@@IMAGE@@', () => record.image + '@' + record.digest)
    .replace('@@COMPOSE@@', () => asset('compose.yaml').trimEnd())
  if (Buffer.byteLength(script) > 31 * 1024) throw new Error('Startup instructions too large')
  const template = asset('installer.html')
  if (!template.includes('/* STARTUP */ null') || !template.includes('@@COMMIT@@')) {
    throw new Error('Missing installer template markers')
  }
  return template
    .replace('/* STARTUP */ null', () => JSON.stringify(script).replaceAll('<', '\\u003c'))
    .replace('@@COMMIT@@', commit.slice(0, 12))
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const record = JSON.parse(readFileSync(process.argv[2] ?? 'release.json', 'utf8'))
  writeFileSync('Start-TrustRed.html', buildInstaller(record, process.env.GITHUB_SHA ?? ''), {
    flag: 'wx',
  })
}
