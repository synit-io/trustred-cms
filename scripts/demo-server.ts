import { spawn, execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { demoDatabase, isDisposableDemo, nextDemoHour } from '../src/lib/trustred/courses/demo'

// Never delete or reuse a database. Only the demo Compose service gets these empty mounts.
if (
  !isDisposableDemo() ||
  process.env.PAYLOAD_SECRET ||
  process.env.SETUP_TOKEN ||
  process.env.SETUP_TOKEN_SHA256
) {
  throw new Error('Use the separate demo Compose file without site configuration.')
}
demoDatabase()
for (const path of ['/app/data', '/app/media']) {
  if (readdirSync(path).length) throw new Error('Refusing to reuse demo storage.')
}
process.env.PAYLOAD_SECRET = randomBytes(32).toString('hex')
process.env.TRUSTRED_DEMO_LOGIN = randomBytes(24).toString('hex')
process.env.TRUSTRED_ALLOW_DEMO_CONTENT = 'true'
for (const script of ['run-migrations', 'seed']) {
  execFileSync(process.execPath, ['scripts/' + script + '.js'], { stdio: 'inherit' })
}

const reset = nextDemoHour(Date.now())
console.log('Disposable demo ready. Next reset:', new Date(reset).toISOString())
const server = spawn(process.execPath, ['server.js'], { stdio: 'inherit' })
function stop() {
  server.kill('SIGTERM')
  setTimeout(() => server.kill('SIGKILL'), 15000).unref()
}
const timer = setTimeout(stop, reset - Date.now())
process.once('SIGTERM', stop)
process.once('SIGINT', stop)
server.once('exit', (code) => {
  clearTimeout(timer)
  process.exitCode = code ?? 0
})
