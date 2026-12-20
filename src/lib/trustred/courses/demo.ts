import { lstatSync, statfsSync } from 'node:fs'
import { basename, isAbsolute } from 'node:path'
import { getPublicOrigin } from '../environment'

export const demoFile = 'trustred-course-demo.sqlite'

export function isCourseDemo() {
  return process.env.DEMO_MODE?.trim().toLowerCase() === 'true'
}

export function isDisposableDemo() {
  return isCourseDemo() && process.env.TRUSTRED_DISPOSABLE_DEMO === 'true'
}

export function nextDemoHour(now: number) {
  const hour = 3600000
  return (Math.floor(now / hour) + 1) * hour
}

export function demoDatabase() {
  const url = process.env.DATABASE_URL ?? ''
  const path = url.slice(5)
  const origin = new URL(getPublicOrigin())
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
  const isolated = isDisposableDemo()
    ? process.env.NODE_ENV === 'production' &&
      path === '/app/data/' + demoFile &&
      (local || origin.protocol === 'https:') &&
      // Linux TMPFS_MAGIC. An ordinary production bind mount must fail closed.
      ['/app/data', '/app/media'].every((dir) => statfsSync(dir).type === 0x01021994)
    : ['development', 'test'].includes(process.env.NODE_ENV ?? '') && local
  if (
    !isCourseDemo() ||
    !isolated ||
    process.env.S3_BUCKET ||
    !url.startsWith('file:') ||
    !isAbsolute(path) ||
    basename(path) !== demoFile ||
    /[?#%]/.test(path)
  )
    throw new Error('Courses demo requires a dedicated disposable database.')
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw new Error('Unsafe demo database.')
  return url
}
