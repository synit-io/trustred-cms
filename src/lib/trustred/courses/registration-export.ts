import { sql } from '@payloadcms/db-sqlite'
import type { PayloadRequest } from 'payload'

import { getSiteTimeZone } from '../time'
import { participantFilter } from './participant-lists'
import {
  assertRevenueAccess,
  registrationEnvironment,
  revenueQuery,
  type CurrencyRevenue,
} from './revenue'

const columns = [
  'id',
  'course',
  'first_name',
  'last_name',
  'email',
  'phone',
  'status',
  'waiting_list_position',
  'submitted_at',
  'reviewed_at',
  'reviewed_by',
  'payment_status',
  'payment_provider',
  'payment_amount_cents',
  'payment_currency',
  'payment_paid_at',
] as const
const header = [
  ...columns,
  'course_total_revenue_cents',
  'course_total_revenue_currency',
  'course_revenue_by_currency',
  'payment_environment',
  'revenue_environment',
  'exported_at',
].join(',')

type Row = Record<(typeof columns)[number], string | number | null> & {
  course_id: number
  environment: string
  cursor_id: number
  submitted_at: string
}

function csvCell(value: string | number | null) {
  const raw = String(value ?? '')
  const safe = /^[=+@-]/.test(raw.trimStart()) ? "'" + raw : raw
  return /[",\r\n]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe
}

function csvLine(row: Row, groups: CurrencyRevenue[], exportedAt: string) {
  const single = groups.length === 1 && groups[0].currency !== 'UNKNOWN' ? groups[0] : null
  return [
    ...columns.map((key) => row[key]),
    single?.totalRevenueCents ?? (groups.length ? null : 0),
    single?.currency ?? null,
    JSON.stringify(
      Object.fromEntries(groups.map((group) => [group.currency, group.totalRevenueCents])),
    ),
    row.payment_status === 'paid' ? row.environment : null,
    row.environment,
    exportedAt,
  ]
    .map(csvCell)
    .join(',')
}

export async function registrationExport(req: PayloadRequest, params: URLSearchParams) {
  // Check access before processing filters or returning even the CSV header.
  await assertRevenueAccess(req)
  const filters = Object.fromEntries(
    ['q', 'courseId', 'status', 'dateFrom', 'dateTo'].map((key) => {
      const values = params.getAll(key)
      return [key, values.length > 1 ? values : values[0]]
    }),
  )
  const filter = participantFilter(filters, getSiteTimeZone())
  const encoder = new TextEncoder()
  let cursor: Row | undefined
  const limit = 100
  // WAL permits writers while the export holds a read snapshot. Bound the
  // snapshot lifetime even if a client disconnects without cancelling.
  const db = req.payload.db.drizzle
  const snapshot = await db.$client.transaction('read')
  async function rowsOf<T>(query: ReturnType<typeof sql>) {
    const { sql: statement, params: args } = db
      .select({ row: sql`*` })
      .from(sql`(${query})`)
      .toSQL()
    return (await snapshot.execute({ sql: statement, args: args as (string | number)[] }))
      .rows as unknown as T[]
  }
  const totals = new Map<string, CurrencyRevenue[]>()
  const exportedAt = new Date().toISOString()
  try {
    for (const entry of await rowsOf<CurrencyRevenue & { course: number }>(revenueQuery())) {
      const key = entry.course + ':' + entry.environment
      const group = totals.get(key) ?? []
      group.push(entry)
      totals.set(key, group)
    }
  } catch (error) {
    snapshot.close()
    throw error
  }
  let timeout: ReturnType<typeof setTimeout>
  function close() {
    clearTimeout(timeout)
    snapshot.close()
  }
  const stream = new ReadableStream<Uint8Array>({
    cancel: close,
    start(controller) {
      timeout = setTimeout(() => {
        close()
        controller.error(new Error('CSV-Export abgelaufen. Bitte Filter eingrenzen.'))
      }, 120000)
      timeout.unref()
      controller.enqueue(encoder.encode(header))
    },
    async pull(controller) {
      try {
        const after = cursor
          ? sql`AND (r.submitted_at, r.id) < (${cursor.submitted_at}, ${cursor.cursor_id})`
          : sql``
        const rows = await rowsOf<Row>(sql`
        SELECT ${registrationEnvironment} AS environment,r.id AS cursor_id, r.course_id, COALESCE(r.legacy_id, r.id) AS id,
          c.title AS course, r.first_name, r.last_name, r.email, r.phone, r.status,
          r.waiting_list_position, r.submitted_at, r.reviewed_at,
          COALESCE('cms:' || r.reviewed_by_id, r.legacy_reviewer_id) AS reviewed_by,
          COALESCE(r.payment_status, 'not_required') AS payment_status,
          r.payment_provider, r.payment_amount_cents, r.payment_currency, r.payment_paid_at
        FROM course_registrations r JOIN courses c ON c.id = r.course_id
        LEFT JOIN course_payments p ON p.registration_id=r.id
        WHERE (${filter}) ${after}
        ORDER BY r.submitted_at DESC, r.id DESC LIMIT ${limit}
      `)
        cursor = rows.at(-1)
        if (rows.length) {
          const lines = rows.map((row) =>
            csvLine(row, totals.get(row.course_id + ':' + row.environment) ?? [], exportedAt),
          )
          controller.enqueue(encoder.encode('\n' + lines.join('\n')))
        }
        if (rows.length < limit) {
          close()
          controller.close()
        }
      } catch (error) {
        close()
        throw error
      }
    },
  })
  return new Response(stream, {
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename=registrations-v2-${exportedAt.slice(0, 10)}.csv`,
    },
  })
}
