import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
export async function workerChild(
  mode: 'payment' | 'interrupt' | 'disabled' | 'reject' | 'accept',
  id?: number,
) {
  return promisify(execFile)(
    process.execPath,
    ['--import=tsx/esm', 'tests/helpers/workerDelivery.ts', mode, ...(id ? [String(id)] : [])],
    {
      env: { ...process.env, PAYLOAD_MIGRATING: 'true', NODE_ENV: 'test' },
      timeout: 20000,
    },
  )
}
