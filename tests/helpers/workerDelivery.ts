import { recoverPayments } from '../../src/lib/trustred/courses/payments'
import { getPayload } from 'payload'
import config from '../../src/payload.config'
import { drainFormMail } from '../../src/lib/trustred/deferred-email'
import { drainOutbox } from '../../src/lib/trustred/courses/outbox'

const [mode, submission] = process.argv.slice(2)
if (!process.env.DATABASE_URL?.includes('/trustred-vitest-') || process.env.NODE_ENV !== 'test')
  throw new Error('Requires disposable Vitest database')
const cms = await getPayload({ config })
try {
  let calls = 0
  cms.sendEmail = async () => {
    calls++
    if (mode === 'interrupt') process.exit(42)
    if (mode === 'disabled') return { skipped: true }
    if (mode === 'reject' && calls === 1) return { rejected: ['one@example.test'] }
    return { accepted: ['two@example.test'] }
  }
  if (mode === 'payment') {
    await recoverPayments(cms, new Date(), () => false, {
      lookup: async () => process.exit(43),
      createOrder: async () => {
        throw new Error('Unexpected create')
      },
      capture: async () => {
        throw new Error('Unexpected capture')
      },
    })
  } else if (submission) await drainFormMail(cms, Number(submission))
  else await drainOutbox(cms, 1)
  console.log('Sink calls ' + calls)
} finally {
  if ('close' in cms.db.client && typeof cms.db.client.close === 'function') cms.db.client.close()
  await cms.destroy()
}
