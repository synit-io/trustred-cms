import 'dotenv/config'
import { parseArgs } from 'node:util'
import { getPayload } from 'payload'
import config from '../src/payload.config'
import { retirePaymentInput } from '../src/lib/trustred/courses/payment-retention'

async function main() {
  const {
    values: { before, apply },
  } = parseArgs({ options: { before: { type: 'string' }, apply: { type: 'boolean' } } })
  if (!before || !process.env.DATABASE_URL) throw new Error('Missing cutoff or database')
  process.env.PAYLOAD_MIGRATING = 'true'
  const payload = await getPayload({ config })
  try {
    console.log(JSON.stringify(await retirePaymentInput(payload, before, apply)))
  } finally {
    payload.db.client.close()
  }
}

main().catch(() => {
  console.error(
    'Payment input maintenance failed. Check DATABASE_URL, schema and --before UTC timestamp.',
  )
  process.exitCode = 1
})
