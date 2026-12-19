import { getPublicOrigin } from '../environment'

type Environment = 'sandbox' | 'live'
// Only lift this release gate after the approved provider rehearsal.
// Keep lookup available for existing orders in their original environment.
export function payPalWritesAllowed(environment: Environment | null | undefined) {
  return environment === 'sandbox'
}

type OrderInput = {
  orderReference: string
  requestId: string
  amountCents: number
  currency: string
  title: string
}
export type PayPalObservation = {
  orderId: string
  customId: string | null
  captureId: string
  status: string
  amountCents: number
  currency: string
  paidAt?: string
  voidedWithoutCapture?: boolean
  additionalCaptures?: string[]
}
export interface PayPalProvider {
  createOrder(input: OrderInput): Promise<{ orderId: string; approvalUrl: string }>
  lookup(orderId: string): Promise<PayPalObservation>
  capture(orderId: string, requestId: string): Promise<PayPalObservation>
}

// Courses stores cents. Do not silently round amounts for zero-decimal currencies.
const currencies = new Set(
  'AUD BRL CAD CNY CZK DKK EUR HKD ILS MYR MXN NZD NOK PHP PLN GBP RUB SGD SEK CHF THB USD'.split(
    ' ',
  ),
)
export function payPalCurrencySupported(currency: string) {
  return currencies.has(currency)
}

function credentials(environment: Environment) {
  const prefix = environment === 'live' ? 'PAYPAL_LIVE_' : 'PAYPAL_SANDBOX_'
  return {
    id: process.env[prefix + 'CLIENT_ID']?.trim(),
    secret: process.env[prefix + 'CLIENT_SECRET']?.trim(),
  }
}
export function payPalConfigured(environment: Environment) {
  if (environment === 'live' && !getPublicOrigin().startsWith('https://')) return false
  const { id, secret } = credentials(environment)
  return Boolean(id && secret && process.env.DEMO_MODE?.trim().toLowerCase() !== 'true')
}

type Money = { currency_code?: string; value?: string }
type Capture = { id?: string; status?: string; amount?: Money; create_time?: string }
type Order = {
  id?: string
  status?: string
  links?: { rel?: string; href?: string }[]
  purchase_units?: { custom_id?: string; amount?: Money; payments?: { captures?: Capture[] } }[]
}

function invalid(): never {
  // Never attach provider response bodies, headers or URLs to errors.
  throw new Error('PayPal-Anfrage fehlgeschlagen.')
}

function observation(order: Order): PayPalObservation {
  const units = order.purchase_units ?? []
  const captures = units.flatMap((unit) => unit.payments?.captures ?? [])
  const first = captures[0]
  const payments = units[0]?.payments
  // Explicit null, unknown settlement fields or malformed capture data
  // cannot be treated as proof that no money moved.
  const emptyPayments =
    payments === undefined ||
    (payments !== null &&
      typeof payments === 'object' &&
      !Array.isArray(payments) &&
      Object.keys(payments).every(
        (key) =>
          key === 'captures' && Array.isArray(payments.captures) && payments.captures.length === 0,
      ))
  const money = first ? first.amount : units[0]?.amount
  const value = money?.value
  const parts = typeof value === 'string' && /^(\d+)(?:\.(\d{1,2}))?$/.exec(value)
  const amount = parts ? Number(parts[1] + (parts[2] ?? '').padEnd(2, '0')) : 0
  // Return incomplete/multiple captures as mismatches for durable review.
  // Never substitute the requested order ID, order status or price for missing evidence.
  return {
    orderId: typeof order.id === 'string' ? order.id : '',
    customId:
      units.length === 1 && typeof units[0].custom_id === 'string' ? units[0].custom_id : null,
    captureId: typeof first?.id === 'string' ? first.id : '',
    status: first
      ? first.status === 'APPROVED'
        ? ''
        : (first.status ?? '')
      : (order.status ?? ''),
    currency: money?.currency_code ?? '',
    amountCents: Number.isSafeInteger(amount) ? amount : 0,
    ...(first?.create_time ? { paidAt: first.create_time } : {}),
    ...(order.status === 'VOIDED' && units.length === 1 && emptyPayments
      ? { voidedWithoutCapture: true }
      : {}),
    ...(captures.length > 1
      ? { additionalCaptures: captures.slice(1).map((item) => item.id ?? '') }
      : {}),
  }
}

export function payPalProvider(environment: Environment): PayPalProvider {
  const host = environment === 'live' ? 'api-m.paypal.com' : 'api-m.sandbox.paypal.com'
  async function send(path: string, init: RequestInit) {
    const response = await fetch('https://' + host + path, {
      ...init,
      signal: AbortSignal.timeout(10_000),
      redirect: 'error',
      cache: 'no-store',
    })
    if (!response.ok) invalid()
    return response.json()
  }
  async function request(path: string, requestId?: string, body?: object): Promise<Order> {
    if (body && !payPalWritesAllowed(environment)) invalid()
    if (!payPalConfigured(environment)) invalid()
    const { id, secret } = credentials(environment)
    const token = await send('/v1/oauth2/token', {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(id + ':' + secret).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    })
    if (typeof token?.access_token !== 'string' || !token.access_token) invalid()
    if (body && !requestId) invalid()
    return send('/v2/checkout/orders' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: 'Bearer ' + token.access_token,
        ...(requestId
          ? {
              'PayPal-Request-Id': requestId,
              Prefer: 'return=representation',
              'Content-Type': 'application/json',
            }
          : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  }
  function path(orderId: string) {
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(orderId)) invalid()
    return '/' + orderId
  }
  return {
    async createOrder(input) {
      const { amountCents, currency, orderReference } = input
      if (
        !Number.isSafeInteger(amountCents) ||
        amountCents < 1 ||
        !payPalCurrencySupported(currency)
      )
        invalid()
      const origin = getPublicOrigin()
      const callback = (action: string) =>
        origin + '/kurse/paypal/' + action + '?state=' + encodeURIComponent(orderReference)
      const order = await request('', input.requestId, {
        intent: 'CAPTURE',
        purchase_units: [
          {
            custom_id: orderReference,
            description: Array.from(input.title).slice(0, 127).join(''),
            amount: {
              currency_code: currency,
              value:
                Math.floor(amountCents / 100) + '.' + String(amountCents % 100).padStart(2, '0'),
            },
          },
        ],
        payment_source: {
          paypal: {
            experience_context: {
              return_url: callback('return'),
              cancel_url: callback('cancel'),
              user_action: 'PAY_NOW',
            },
          },
        },
      })
      const approvalUrl = order.links?.find(
        (link) => link.rel === 'payer-action' || link.rel === 'approve',
      )?.href
      if (!order.id || !approvalUrl) invalid()
      return { orderId: order.id, approvalUrl }
    },
    async lookup(id) {
      return observation(await request(path(id)))
    },
    async capture(id, requestId) {
      return observation(await request(path(id) + '/capture', requestId, {}))
    },
  }
}
