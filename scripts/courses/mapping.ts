import { getPublicOrigin } from '../../src/lib/trustred/environment'
import { createHash } from 'node:crypto'
import { toPublicSlug } from '../../src/lib/trustred/slugify'
import { reservedCourseSlugs } from '../../src/lib/trustred/courses/validation'
import { parseMailbox, validateRegistration } from '../../src/lib/trustred/courses/intake'

export type Entry = { key: unknown[]; value: unknown }
export type Data = Record<string, Entry[]>
export type Row = { table: string; values: Record<string, string | number | null> }
type RecordData = Record<string, unknown>

// Only authoritative families have bodies. Derived indexes are rebuilt by SQLite.
// Never transfer runtime ownership, old access links, sessions or demo state.
export const families = {
  authoritative: [
    'users',
    'bootstrap',
    'courses',
    'registrations',
    'pending_paid_registrations',
    'pending_paid_registration_fingerprints',
    'course_notification_events',
    'course_reminders_sent',
    'audit_logs',
    'email_logs',
    'email_outbox',
    'email_outbox_events',
    'email_dead_letters',
  ],
  derived: [
    'users_by_email',
    'course_revision',
    'registrations_by_course',
    'registrations_by_status',
    'registrations_by_submitted',
    'registration_fingerprints',
    'pending_paid_registrations_by_course',
    'admin_registration_submission_index',
    'audit_logs_by_entity',
    'email_logs_by_registration',
    'public_snapshot',
  ],
  transient: ['locks', 'security'],
  excluded: [
    'registration_optin_current',
    'registration_optin_tokens',
    'dka',
    'sessions',
    'magic_links',
    'demo_state',
  ],
}

function check(valid: unknown, reason = 'Invalid export record'): asserts valid {
  if (!valid) throw new Error(reason)
}
function record(value: unknown): RecordData {
  check(value && typeof value === 'object' && !Array.isArray(value))
  return value as RecordData
}
function text(value: unknown) {
  check(typeof value === 'string' && value.trim() && !value.includes('\0'))
  return value
}
function optional(value: unknown) {
  if (value == null) return null
  check(typeof value === 'string' && !value.includes('\0'))
  return value
}
function id(value: unknown) {
  const key = text(value)
  check(/^[A-Za-z0-9_.-]{1,160}$/.test(key), 'Invalid source identifier')
  return key
}
function integer(value: unknown, min = 1, max = Number.MAX_SAFE_INTEGER) {
  check(typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max)
  return value
}
function flag(value: unknown) {
  check(typeof value === 'boolean')
  return Number(value)
}
function date(value: unknown) {
  const raw = text(value)
  check(
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(raw) &&
      Number.isFinite(Date.parse(raw)) &&
      new Date(raw.slice(0, 10) + 'T00:00:00Z').toISOString().startsWith(raw.slice(0, 10)),
    'Invalid export date',
  )
  return new Date(raw).toISOString()
}
function maybeDate(value: unknown) {
  return value == null ? null : date(value)
}
function currency(value: unknown) {
  const code = text(value).toUpperCase()
  check(/^[A-Z]{3}$/.test(code), 'Invalid currency')
  return code
}
function choice(value: unknown, choices: string[]) {
  const key = text(value)
  check(choices.includes(key), 'Unsupported source state')
  return key
}

function participant(r: RecordData) {
  return validateRegistration({
    firstName: text(r.firstName),
    lastName: text(r.lastName),
    email: text(r.email),
    street: text(r.street),
    houseNumber: text(r.houseNumber),
    postalCode: text(r.postalCode),
    city: text(r.city),
    phone: optional(r.phone) ?? '',
    consentAccepted: !!flag(r.consentAccepted),
  })
}
function fingerprint(course: string | number, input: ReturnType<typeof participant>) {
  const fields = [
    input.email,
    input.firstName,
    input.lastName,
    input.street,
    input.houseNumber,
    input.postalCode,
    input.city,
    input.phone ?? '',
  ]
  return createHash('sha256')
    .update([course, ...fields.map((v) => v.trim().toLowerCase().replace(/\s+/g, ' '))].join('\0'))
    .digest('hex')
}
function auditValue(value: unknown) {
  const serialized = optional(value)
  if (serialized === null) return null
  try {
    JSON.parse(serialized)
  } catch {
    throw new Error('Invalid audit JSON')
  }
  return serialized
}

function courseFields(r: RecordData) {
  const startsAt = date(r.startsAt),
    endsAt = date(r.endsAt)
  const registrationOpensAt = maybeDate(r.registrationOpensAt),
    registrationClosesAt = maybeDate(r.registrationClosesAt)
  check(
    startsAt < endsAt &&
      (!registrationOpensAt ||
        !registrationClosesAt ||
        registrationOpensAt < registrationClosesAt) &&
      (!registrationClosesAt || registrationClosesAt <= startsAt),
    'Invalid course window',
  )
  const pricingType = choice(r.pricingType ?? 'free', ['paid', 'free'])
  const paid = pricingType === 'paid'
  return {
    title: text(r.title),
    description: text(r.description),
    location: text(r.location),
    startsAt,
    endsAt,
    registrationOpensAt,
    registrationClosesAt,
    capacity: integer(r.capacity),
    waitingListEnabled: !!flag(r.waitingListEnabled),
    pricingType,
    feeAmountCents: paid ? integer(r.feeAmountCents) : null,
    feeCurrency: paid ? currency(r.feeCurrency ?? 'EUR') : null,
    status: choice(r.status, ['draft', 'active', 'archived']),
    reminderDaysBefore: r.reminderDaysBefore == null ? null : integer(r.reminderDaysBefore, 1, 60),
  }
}

export function planCourses(
  data: Data,
  sourceId: string,
  users: Map<string, number>,
  ids: (table: string, legacy: string) => number,
  slugs: Set<string>,
  capturedAt?: string,
): Row[] {
  id(sourceId)
  for (const [family, entries] of Object.entries(data)) {
    check(families.authoritative.includes(family), 'Unexpected export family')
    const keys = new Set<string>()
    for (const entry of entries) {
      const key = JSON.stringify(entry.key)
      check(
        Array.isArray(entry.key) && entry.key[0] === family && !keys.has(key),
        'Duplicate or misplaced source key',
      )
      keys.add(key)
    }
  }
  function records(family: string) {
    return (data[family] ?? []).map(({ key, value }) => {
      const r = record(value)
      check(
        key.length === (family === 'course_notification_events' ? 3 : 2) && key.at(-1) === id(r.id),
        'Mismatched record key',
      )
      if (key.length === 3) check(key[1] === r.createdAt)
      return r
    })
  }
  const rows: Row[] = []
  const seen = new Set<string>()
  function add(table: string, legacy: string, created: string, fields: Row['values']) {
    const identity = JSON.stringify([table, legacy])
    check(!seen.has(identity), 'Duplicate target identity')
    seen.add(identity)
    const values = {
      id: integer(ids(table, legacy)),
      source_id: sourceId,
      legacy_id: legacy,
      source_created_at: created,
      created_at: created,
      updated_at: created,
      ...fields,
    }
    rows.push({ table, values })
    return values.id
  }
  for (const user of records('users')) {
    check(parseMailbox(text(user.email)) === user.emailNormalized, 'Invalid staff mailbox')
    flag(user.active)
    choice(user.role, ['admin', 'super_admin', 'editor', 'viewer', 'approver'])
    date(user.createdAt)
    if (user.authVersion !== undefined) integer(user.authVersion, 0)
  }
  for (const { key, value } of data.bootstrap ?? []) {
    check(key.length === 3 && key[1] === 'initial_admin' && value === true)
    parseMailbox(text(key[2]))
  }
  const courses = new Map<string, { id: number; startsAt: string; path: string }>()
  for (const row of records('courses')) {
    const legacy = id(row.id)
    const c = courseFields(row)
    const base = toPublicSlug(c.title) || 'kurs'
    let slug = base
    for (let i = 2; slugs.has(slug) || reservedCourseSlugs.includes(slug); i++)
      slug = base + '-' + i
    slugs.add(slug)
    const target = add('courses', legacy, date(row.createdAt), {
      title: c.title,
      slug,
      description: c.description,
      location: c.location,
      starts_at: c.startsAt,
      ends_at: c.endsAt,
      registration_opens_at: c.registrationOpensAt,
      registration_closes_at: c.registrationClosesAt,
      capacity: c.capacity,
      waiting_list_enabled: Number(c.waitingListEnabled),
      pricing_type: c.pricingType,
      fee_amount_cents: c.feeAmountCents,
      fee_currency: c.feeCurrency,
      status: c.status,
      reminder_days_before: c.reminderDaysBefore,
      revision: 1,
    })
    courses.set(legacy, {
      id: target,
      startsAt: c.startsAt,
      path: c.status === 'active' ? '/kurse/' + slug : '/kurse',
    })
  }
  function course(key: unknown) {
    const value = courses.get(id(key))
    check(value, 'Missing course')
    return value
  }
  const registrations = new Map<
    string,
    {
      id: number
      course: number
      reservation: number
      submitted: string
      hash: string
      row: RecordData
    }
  >()
  function registration(key: unknown) {
    const value = registrations.get(id(key))
    check(value, 'Missing registration')
    return value
  }
  const positions = new Map<number, Set<number>>()
  const claims = new Set<string>()
  const captures = new Map<string, string>()
  function reserve(legacy: string, created: string, course: number, hash: string) {
    check(!claims.has(hash), 'Duplicate participant claim')
    claims.add(hash)
    return add('course_reservations', legacy, created, { course_id: course, fingerprint: hash })
  }
  function captureOwner(capture: string, owner: string) {
    check(!captures.has(capture) || captures.get(capture) === owner, 'Conflicting capture')
    captures.set(capture, owner)
  }
  // Export keys are in KV order. Allocate registration IDs in that order so equal
  // submission times have the same ordering on either side of a fanout cursor.
  let lastLegacy = ''
  for (const r of records('registrations')) {
    check(id(r.id) > lastLegacy, 'Unordered registration keys')
    lastLegacy = id(r.id)
    const legacy = id(r.id),
      c = course(r.courseId),
      input = participant(r)
    const submitted = date(r.submittedAt),
      hash = fingerprint(c.id, input)
    const reservation = reserve('registration:' + legacy, submitted, c.id, hash)
    const reviewer = r.reviewedBy == null ? null : id(r.reviewedBy)
    const paid = choice(r.paymentStatus ?? 'not_required', ['not_required', 'paid']) === 'paid'
    const status = choice(r.status, [
      'submitted',
      'pending_review',
      'waitlisted',
      'approved',
      'rejected',
      'cancelled',
    ])
    const position = r.waitingListPosition == null ? null : integer(r.waitingListPosition)
    check((status === 'waitlisted') === (position !== null), 'Mismatched waiting-list status')
    if (position !== null) {
      const seats = positions.get(c.id) ?? new Set<number>()
      check(!seats.has(position), 'Duplicate waiting-list position')
      seats.add(position)
      positions.set(c.id, seats)
    }
    const provider = paid ? choice(r.paymentProvider, ['paypal', 'demo']) : null
    if (paid) captureOwner(provider + ':' + id(r.paymentCaptureId), legacy)
    else
      check(
        [
          r.paymentProvider,
          r.paymentCaptureId,
          r.paymentAmountCents,
          r.paymentCurrency,
          r.paymentPaidAt,
        ].every((x) => x == null),
        'Inconsistent unpaid registration',
      )
    const target = add('course_registrations', legacy, submitted, {
      course_id: c.id,
      reservation_id: reservation,
      first_name: input.firstName,
      last_name: input.lastName,
      street: input.street,
      house_number: input.houseNumber,
      postal_code: input.postalCode,
      city: input.city,
      email: input.email,
      phone: input.phone ?? null,
      consent_accepted: 1,
      submitted_at: submitted,
      double_opt_in_requested_at: maybeDate(r.doubleOptInRequestedAt) ?? submitted,
      double_opt_in_confirmed_at: maybeDate(r.doubleOptInConfirmedAt),
      reviewed_at: maybeDate(r.reviewedAt),
      reviewed_by_id: reviewer ? (users.get(reviewer) ?? null) : null,
      legacy_reviewer_id: reviewer,
      status,
      waiting_list_position: position,
      admin_message: optional(r.adminMessage),
      internal_notes: optional(r.internalNotes),
      payment_status: paid ? 'paid' : 'not_required',
      payment_provider: provider,
      payment_capture_id: paid ? id(r.paymentCaptureId) : null,
      payment_amount_cents: paid ? integer(r.paymentAmountCents) : null,
      payment_currency: paid ? currency(r.paymentCurrency) : null,
      payment_paid_at: paid ? date(r.paymentPaidAt) : null,
    })
    registrations.set(legacy, { id: target, course: c.id, reservation, submitted, hash, row: r })
  }

  for (const seats of positions.values()) {
    for (const position of seats) check(position <= seats.size, 'Waiting-list gap')
  }

  const pending = new Map<string, number>(),
    reserved = new Set<string>(),
    orders = new Set<string>()
  const fingerprints = new Map<string, string>()
  for (const { key, value } of data.pending_paid_registration_fingerprints ?? []) {
    check(key.length === 3 && !fingerprints.has(id(value)))
    fingerprints.set(id(value), id(key[1]) + ':' + text(key[2]))
  }
  for (const p of records('pending_paid_registrations')) {
    check(p.confirmationToken === undefined, 'Unredacted checkout')
    // Standalone persists the last owner even after completion. Never carry a lock
    // across cutover or reclaim a non-terminal checkout before its lease expired.
    if (p.reconcileOwner != null && p.status !== 'finalized' && p.status !== 'requires_review') {
      check(
        capturedAt && p.reconcileAfter && date(p.reconcileAfter) <= date(capturedAt),
        'Outstanding checkout owner',
      )
    }
    const legacy = id(p.id),
      c = course(p.courseId),
      created = date(p.createdAt),
      target = id(p.registrationId)
    const fields = record(p.registrationInput),
      input = participant(fields)
    check(
      fields.courseId === p.courseId && !reserved.has(target),
      'Conflicting reserved registration',
    )
    reserved.add(target)
    const sourceHash = fingerprint(id(p.courseId), input),
      hash = fingerprint(c.id, input)
    if (p.fingerprint != null) check(p.fingerprint === sourceHash, 'Invalid checkout fingerprint')
    if (fingerprints.has(legacy)) {
      check(
        fingerprints.get(legacy) === p.courseId + ':' + sourceHash,
        'Conflicting checkout claim',
      )
      fingerprints.delete(legacy)
    }
    const status = choice(p.status, [
      'creating',
      'checkout_created',
      'capture_started',
      'settlement_pending',
      'captured',
      'finalized',
      'requires_review',
    ])
    const order = optional(p.paypalOrderId) || null
    if (order) {
      check(!orders.has(order), 'Duplicate order')
      orders.add(order)
    }
    const linked = registrations.get(target)
    const capture = p.capture == null ? null : record(p.capture)
    const paid = maybeDate(p.capturePaidAt)
    const expected = integer(p.feeAmountCents),
      code = currency(p.feeCurrency)
    if (capture) {
      if (capture.captureId) captureOwner('paypal:' + id(capture.captureId), target)
      if (status !== 'requires_review')
        check(
          capture.orderId === order &&
            capture.customId === legacy &&
            integer(capture.amountCents) === expected &&
            currency(capture.currency) === code,
          'Conflicting provider evidence',
        )
    }
    if (status === 'finalized') check(linked, 'Orphaned finalized payment')
    if (status === 'captured' || status === 'finalized' || linked)
      check(
        capture?.status === 'COMPLETED' && capture.captureId && paid,
        'Missing settlement evidence',
      )
    if (linked)
      check(
        linked.hash === hash &&
          linked.row.paymentProvider === 'paypal' &&
          linked.row.paymentCaptureId === capture?.captureId &&
          linked.row.paymentAmountCents === expected &&
          currency(linked.row.paymentCurrency) === code &&
          date(linked.row.paymentPaidAt) === paid,
        'Payment and registration disagree',
      )
    const reservation = linked?.reservation ?? reserve('payment:' + legacy, created, c.id, hash)
    const mapped = add('course_payments', legacy, created, {
      course_id: c.id,
      reservation_id: reservation,
      registration_id: linked?.id ?? null,
      reserved_registration_id: target,
      registration_input: JSON.stringify(input),
      provider: 'paypal',
      pending_id: legacy,
      order_id: order,
      request_id: 'create-' + legacy,
      capture_request_id: p.captureStateVersion === 1 ? 'capture-' + legacy : null,
      capture_state_version:
        p.captureStateVersion == null ? null : integer(p.captureStateVersion, 1, 1),
      expected_amount_cents: expected,
      expected_currency: code,
      captured_amount_cents: capture ? integer(capture.amountCents, 0) : null,
      captured_currency: capture ? currency(capture.currency) : null,
      capture_id: capture ? optional(capture.captureId) || null : null,
      capture_status: capture ? text(capture.status) : null,
      observation: capture
        ? JSON.stringify({
            orderId: text(capture.orderId),
            captureId: optional(capture.captureId),
            status: capture.status,
            customId: optional(capture.customId),
            amountCents: capture.amountCents,
            currency: capture.currency,
          })
        : null,
      status,
      revision: 1,
      expires_at: date(p.expiresAt),
      reconcile_after: maybeDate(p.reconcileAfter),
      paid_at: paid,
      last_error: optional(p.lastError),
      review_reason:
        status === 'requires_review'
          ? (optional(p.lastError) ?? 'Importierte Zahlung prüfen.')
          : null,
    })
    pending.set(legacy, mapped)
  }
  check(!fingerprints.size, 'Orphaned checkout claim')

  const actions = new Map<string, { audit: number; registration: string }>()
  for (const a of records('audit_logs')) {
    const actor = a.actorUserId == null ? null : id(a.actorUserId)
    const entity = text(a.entityId),
      kind = text(a.entityType),
      created = date(a.createdAt)
    const mapped =
      kind === 'course'
        ? courses.get(entity)?.id
        : kind === 'registration'
          ? registrations.get(entity)?.id
          : kind === 'user'
            ? users.get(entity)
            : kind === 'payment'
              ? pending.get(entity)
              : undefined
    const audit = add('course_activity', id(a.id), created, {
      entity_type: kind,
      entity_id: mapped ? String(mapped) : 'legacy:' + sourceId + ':' + entity,
      actor_id: actor ? (users.get(actor) ?? null) : null,
      legacy_actor_id: actor,
      action: text(a.action),
      old_value: auditValue(a.oldValue),
      new_value: auditValue(a.newValue),
      occurred_at: created,
    })
    if (kind === 'registration') actions.set(id(a.id), { audit, registration: entity })
  }
  for (const log of records('email_logs')) {
    const sent = date(log.sentAt)
    add('course_email_logs', id(log.id), sent, {
      registration_id: registration(log.registrationId).id,
      recipient_email: parseMailbox(text(log.recipientEmail)),
      template_key: text(log.templateKey),
      subject: text(log.subject),
      delivery_status: choice(log.deliveryStatus, ['queued', 'sent', 'failed', 'suppressed']),
      attempt: integer(log.attempt, 0),
      sent_at: sent,
      error_message: optional(log.errorMessage),
    })
  }
  const notifications = new Map<string, { id: number; course: number }>()
  for (const event of records('course_notification_events')) {
    const legacy = id(event.id),
      actor = id(event.actorUserId),
      snapshot = record(event.course),
      c = course(snapshot.id),
      created = date(event.createdAt)
    let cursor = null
    if (event.cursor != null) {
      const previous = record(event.cursor),
        reg = registration(previous.id)
      check(
        reg.course === c.id &&
          reg.submitted === date(previous.submittedAt) &&
          reg.submitted <= created,
        'Invalid notification cursor',
      )
      cursor = JSON.stringify({ id: reg.id, submittedAt: reg.submitted })
    }
    const changes = record(event.changes)
    for (const [field, change] of Object.entries(changes)) {
      choice(field, ['location', 'startsAt', 'endsAt'])
      const values = record(change)
      for (const value of [values.before, values.after]) {
        if (field === 'location') text(value)
        else date(value)
      }
    }
    const mapped = add('course_notifications', legacy, created, {
      course_id: c.id,
      course_snapshot: JSON.stringify({ id: c.id, ...courseFields(snapshot) }),
      changes: JSON.stringify(changes),
      event: choice(event.event, ['course_cancelled', 'course_critical_update']),
      actor_id: users.get(actor) ?? null,
      legacy_actor_id: actor,
      cutoff_at: created,
      cursor,
      recipient_count: integer(event.recipientCount, 0),
    })
    notifications.set(legacy, { id: mapped, course: c.id })
  }
  // A delivery identity may outlive both its job and logs. Preserve the guard
  // without asserting delivery when all we know is that it was claimed.
  const markers = new Map<string, string>(),
    deliveries = new Map<string, string>()
  for (const { key, value } of data.email_outbox_events ?? []) {
    const job = id(value)
    check(key.length === 2 && !markers.has(job), 'Ambiguous delivery marker')
    markers.set(job, text(key[1]))
  }
  // Standalone writes course_reminders_sent at enqueue time, without a start date.
  // An exact event takes precedence, even if the course has since moved.
  const datedReminders = new Set<string>()
  function event(raw: string, job: string) {
    const parts = raw.split(':')
    const kind = parts[0]
    if (kind === 'registration_action') {
      const action = actions.get(id(parts[1]))
      check(parts.length === 2 && action, 'Missing audit for delivery')
      return {
        key: 'registration_action:' + action.audit,
        target: registration(action.registration),
        template: 'legacy',
      }
    }
    const target = registration(
      kind === 'registration_doi' || kind === 'registration_confirmed' ? parts[1] : parts.at(-1),
    )
    let key = 'legacy:' + sourceId + ':' + job
    let template = 'legacy'
    if (kind === 'course_change') {
      check(parts.length === 3)
      const notice = notifications.get(id(parts[1]))
      if (notice) {
        check(target.course === notice.course, 'Mismatched notification')
        key = 'course_change:' + notice.id + ':' + target.id
      }
    } else if (kind === 'course_reminder') {
      const c = course(parts[1])
      check(c.id === target.course, 'Mismatched reminder')
      const starts = date(parts.slice(2, -2).join(':'))
      const days = integer(Number(parts.at(-2)), 1, 60)
      key = ['course_reminder', c.id, starts, days, target.id].join(':')
      datedReminders.add([c.id, days, target.id].join(':'))
      return {
        key,
        target,
        template: 'course_reminder',
        reminder: { courseId: parts[1], startsAt: starts, daysBefore: days },
      }
    } else if (kind === 'registration_confirmed') {
      check(parts.length === 3)
      const category = choice(parts[2], ['admin', 'receipt', 'status'])
      template =
        category === 'admin'
          ? 'admin_new_registration'
          : category === 'status'
            ? 'waitlisted'
            : 'registration_received'
      key = 'registration:' + target.id + ':' + template
    } else {
      check(
        kind === 'registration_doi' && [2, 3].includes(parts.length),
        'Unknown delivery identity',
      )
      template = 'double_opt_in_confirmation'
    }
    return { key, target, template }
  }
  function delivery(key: string, status: string) {
    check(!deliveries.has(key), 'Duplicate delivery identity')
    deliveries.set(key, status)
  }
  for (const family of ['email_outbox', 'email_dead_letters']) {
    for (const job of records(family)) {
      const legacy = id(job.id),
        recipient = registration(job.registrationId),
        template = choice(job.templateKey, [
          'double_opt_in_confirmation',
          'registration_received',
          'pending_review',
          'waitlisted',
          'approved',
          'rejected',
          'cancelled',
          'promoted',
          'course_reminder',
          'course_cancelled',
          'course_critical_update',
          'admin_new_registration',
        ])
      const raw = optional(job.eventKey) ?? markers.get(legacy)
      check(
        !job.leaseOwner &&
          !job.leaseExpiresAt &&
          (!markers.has(legacy) || markers.get(legacy) === raw),
        'Unresolved delivery lease or conflicting identity',
      )
      const binding = raw ? event(raw, legacy) : null
      check(
        !binding ||
          (binding.target.id === recipient.id &&
            (binding.template === 'legacy' || binding.template === template)),
        'Mismatched delivery',
      )
      markers.delete(legacy)
      const key = binding?.key ?? 'legacy:' + sourceId + ':' + legacy
      const reminder = job.reminder == null ? binding?.reminder : record(job.reminder)
      check(
        (template === 'course_reminder') === !!reminder,
        'Missing or unexpected reminder binding',
      )
      if (reminder) {
        const c = course(reminder.courseId)
        check(
          c.id === recipient.course &&
            key ===
              [
                'course_reminder',
                c.id,
                date(reminder.startsAt),
                integer(reminder.daysBefore, 1, 60),
                recipient.id,
              ].join(':'),
          'Invalid reminder binding',
        )
      }
      const expired = template === 'double_opt_in_confirmation'
      check(
        !job.confirmationTokenHash &&
          ![job.text, job.html].some(
            (v) => typeof v === 'string' && /\/api\/registrations\/confirm\?/i.test(v),
          ),
        'Unredacted confirmation message',
      )
      check(
        !expired || [job.text, job.html, job.confirmationTokenHash].every((x) => x == null),
        'Unredacted confirmation message',
      )
      // Preserve approved message text while replacing standalone course actions.
      const rewrite = (body: string) =>
        body.replace(
          /https?:\/\/[^\s"'<>]+?\/courses\/([a-zA-Z0-9_.-]+)(?=[\s"'<>]|$)/g,
          (_, legacyId: string) => {
            const linked = course(legacyId)
            check(
              linked.id === recipient.course && process.env.TRUSTRED_PUBLIC_ORIGIN,
              'Check the message course and CMS origin',
            )
            return getPublicOrigin() + linked.path
          },
        )
      const failed = family === 'email_dead_letters'
      const status = expired ? 'suppressed' : failed ? 'failed' : 'queued'
      delivery(key, status)
      add('course_email_outbox', legacy, date(job.createdAt), {
        registration_id: recipient.id,
        event_key: key,
        template_key: template,
        recipient_email: parseMailbox(text(job.recipientEmail)),
        subject: text(job.subject),
        text: expired ? null : rewrite(text(job.text)),
        html: expired || job.html == null ? null : rewrite(text(job.html)),
        status,
        attempt: integer(job.attempt, 0),
        next_attempt_at: date(job.nextAttemptAt),
        reminder_starts_at: reminder ? date(reminder.startsAt) : null,
        reminder_days_before: reminder ? integer(reminder.daysBefore) : null,
        failed_at: failed ? date(job.failedAt) : null,
        last_error: optional(job.lastError),
      })
    }
  }
  for (const [job, raw] of markers) {
    const { key, target, template } = event(raw, job)
    const status = 'suppressed'
    delivery(key, status)
    add('course_email_outbox', job, target.submitted, {
      registration_id: target.id,
      event_key: key,
      template_key: template,
      status,
      attempt: 0,
    })
  }
  for (const { key: sourceKey, value } of data.course_reminders_sent ?? []) {
    const c = course(sourceKey[1])
    const target = registration(sourceKey[3])
    check(
      value === true && sourceKey.length === 4 && target.course === c.id,
      'Invalid sent reminder',
    )
    const days = integer(sourceKey[2], 1, 60)
    if (datedReminders.has([c.id, days, target.id].join(':'))) continue
    const key = ['course_reminder', c.id, c.startsAt, days, target.id].join(':')

    delivery(key, 'sent')
    add('course_email_outbox', 'sent:' + key, target.submitted, {
      registration_id: target.id,
      event_key: key,
      template_key: 'course_reminder',
      status: 'sent',
      attempt: 0,
    })
  }
  return rows
}
