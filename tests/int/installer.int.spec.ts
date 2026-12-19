// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto'
import { getPayload } from 'payload'
import { expect, it, vi } from 'vitest'

import config from '@/payload.config'
import { createInitialAdmin } from '@/lib/trustred/setup'

it('accepts only the original browser code and only for the first administrator', async () => {
  const payload = await getPayload({ config: await config })
  const code = randomUUID()
  const verifier = createHash('sha256').update(code).digest('hex')
  const form = new FormData()
  form.set('admin.displayName', 'Site owner')
  form.set('admin.email', 'owner@example.test')
  form.set('admin.password', randomUUID())
  form.set('admin.setupToken', verifier)
  try {
    vi.stubEnv('SETUP_TOKEN_SHA256', verifier)
    await expect(createInitialAdmin(payload, form)).rejects.toThrow('configured alone')
    vi.stubEnv('SETUP_TOKEN', undefined)
    vi.stubEnv('SETUP_TOKEN_SHA256', 'incorrect')
    await expect(createInitialAdmin(payload, form)).rejects.toThrow('must be valid')
    vi.stubEnv('SETUP_TOKEN_SHA256', verifier)
    await expect(createInitialAdmin(payload, form)).rejects.toThrow('invalid')
    form.set('admin.setupToken', code)
    expect((await createInitialAdmin(payload, form)).email).toBe('owner@example.test')
    await expect(createInitialAdmin(payload, form)).rejects.toThrow('while no users exist')
  } finally {
    vi.unstubAllEnvs()
  }
})
