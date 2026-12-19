import { lstatSync } from 'node:fs'
import { basename, isAbsolute } from 'node:path'
import { getPublicOrigin } from '../environment'

export const demoFile = 'trustred-course-demo.sqlite'

export function isCourseDemo() {
  return process.env.DEMO_MODE?.trim().toLowerCase() === 'true'
}

export function demoDatabase() {
  const url = process.env.DATABASE_URL ?? ''
  const path = url.slice(5)
  if (
    !isCourseDemo() ||
    !['development', 'test'].includes(process.env.NODE_ENV ?? '') ||
    !['localhost', '127.0.0.1', '[::1]'].includes(new URL(getPublicOrigin()).hostname) ||
    process.env.S3_BUCKET ||
    !url.startsWith('file:') ||
    !isAbsolute(path) ||
    basename(path) !== demoFile ||
    /[?#%]/.test(path)
  )
    throw new Error('Courses demo requires a dedicated local development database.')
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw new Error('Unsafe demo database.')
  return url
}
