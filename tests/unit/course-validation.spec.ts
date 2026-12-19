import { describe, expect, it } from 'vitest'
import {
  courseDateRange,
  courseReminderDate,
  isCourseRegistrationOpen,
  parseCourseDateTime,
  validateCourse,
} from '@/lib/trustred/courses/validation'
import { formatSiteDateTimeInput } from '@/lib/trustred/time'

const zone = 'Europe/Berlin'
function course(fields: Record<string, string> = {}) {
  const form = new FormData()
  for (const [key, value] of Object.entries({
    title: '  Erste Hilfe bei Kindernotfällen  ',
    description: 'Grundlagen',
    location: 'Berlin',
    startsAt: '2026-06-01T09:00',
    endsAt: '2026-06-01T17:00',
    registrationOpensAt: '2026-01-15T09:00',
    registrationClosesAt: '2026-05-01T09:00',
    capacity: '10',
    status: 'active',
    ...fields,
  }))
    form.set(key, value)
  return validateCourse(form, zone)
}

describe('Course editing', () => {
  it('stores local wall times as UTC and round-trips both seasons', () => {
    const data = course({ featuredImage: '7', waitingListEnabled: 'on', reminderDaysBefore: '60' })
    expect(data).toMatchObject({
      slug: 'erste-hilfe-bei-kindernotfaellen',
      title: 'Erste Hilfe bei Kindernotfällen',
      startsAt: '2026-06-01T07:00:00.000Z',
      registrationOpensAt: '2026-01-15T08:00:00.000Z',
      featuredImage: 7,
      waitingListEnabled: true,
      reminderDaysBefore: 60,
    })
    expect(formatSiteDateTimeInput(data.startsAt)).toBe('2026-06-01T09:00')
    expect(formatSiteDateTimeInput(data.registrationOpensAt)).toBe('2026-01-15T09:00')
    expect(parseCourseDateTime('2026-03-29T03:00', zone)).toBe('2026-03-29T01:00:00.000Z')
    expect(parseCourseDateTime('2026-03-29T03:00', 'UTC')).toBe('2026-03-29T03:00:00.000Z')
  })

  it('rejects gaps, overlaps, calendar errors and non-local input', () => {
    for (const local of [
      '2026-03-29T02:30',
      '2026-10-25T02:30',
      '2026-02-30T09:00',
      '2026-01-01T24:00',
      '2026-01-01T09:00Z',
      '',
    ]) {
      expect(() => course({ registrationOpensAt: local })).toThrow('Zeitumstellung')
    }
    expect(() => parseCourseDateTime('2026-04-05T01:45', 'Australia/Lord_Howe')).toThrow()
  })

  it('bounds UTF-8 text before copying a course into history and notifications', () => {
    expect(() => course({ title: 'ä'.repeat(513) })).toThrow('Kurstitel')
    expect(() => course({ location: 'a'.repeat(2049) })).toThrow('Ort')
    expect(() => course({ description: 'a'.repeat(24 * 1024) })).toThrow('Kurstexte')
  })

  it('validates required fields, ordering and integer limits', () => {
    for (const [key, value] of Object.entries({
      title: ' ',
      description: '',
      location: '',
      slug: 'Bestätigen',
      status: 'closed',
      pricingType: 'other',
      endsAt: '2026-06-01T09:00',
      registrationOpensAt: '2026-05-01T09:00',
      registrationClosesAt: '2026-06-01T09:01',
      featuredImage: '-1',
    }))
      expect(() => course({ [key]: value })).toThrow()
    for (const value of ['0', '-1', '1.2', '1e2', '9007199254740992']) {
      expect(() => course({ capacity: value })).toThrow()
      expect(() => course({ reminderDaysBefore: value })).toThrow()
    }
    expect(() => course({ reminderDaysBefore: '61' })).toThrow()
  })

  it('normalizes fees to exact cents and clears them when switching to free', () => {
    const paid = { pricingType: 'paid', feeAmount: '49,90', feeCurrency: 'usd' }
    expect(course(paid)).toMatchObject({ feeAmountCents: 4990, feeCurrency: 'USD' })
    expect(course({ pricingType: 'paid', feeAmount: '0.01' })).toMatchObject({
      feeAmountCents: 1,
      feeCurrency: 'EUR',
    })
    expect(course({ ...paid, feeAmount: '1.1' }).feeAmountCents).toBe(110)
    expect(course({ ...paid, pricingType: 'free' })).toMatchObject({
      feeAmountCents: null,
      feeCurrency: null,
    })
    for (const feeAmount of [
      '',
      '0',
      '0.001',
      '1.001',
      '-1',
      '1e2',
      'NaN',
      '1.2,0',
      '90071992547409.92',
    ]) {
      expect(() => course({ ...paid, feeAmount })).toThrow()
    }
    expect(() => course({ ...paid, feeCurrency: 'EURX' })).toThrow()
  })

  it('includes opening and closing but always stops at start, even with missing historic bounds', () => {
    const data = course()
    const open = Date.parse(data.registrationOpensAt)
    const close = Date.parse(data.registrationClosesAt)
    const start = Date.parse(data.startsAt)
    expect(
      [open - 1, open, close, close + 1].map((now) => isCourseRegistrationOpen(data, now)),
    ).toEqual([false, true, true, false])
    const legacy = { ...data, registrationOpensAt: null, registrationClosesAt: null }
    expect(isCourseRegistrationOpen(legacy, open - 1)).toBe(true)
    expect(isCourseRegistrationOpen(legacy, start - 1)).toBe(true)
    expect(isCourseRegistrationOpen(legacy, start)).toBe(false)
    expect(
      isCourseRegistrationOpen(course({ registrationClosesAt: '2026-06-01T09:00' }), start),
    ).toBe(false)
    for (const status of ['draft', 'archived'])
      expect(isCourseRegistrationOpen(course({ status }), open)).toBe(false)
  })

  it('uses local calendar days for filters and reminders across DST', () => {
    expect(courseDateRange('2026-03-29', '2026-03-29', zone)).toEqual({
      greater_than_equal: '2026-03-28T23:00:00.000Z',
      less_than: '2026-03-29T22:00:00.000Z',
    })
    expect(courseDateRange('2026-10-25', '2026-10-25', zone)).toEqual({
      greater_than_equal: '2026-10-24T22:00:00.000Z',
      less_than: '2026-10-25T23:00:00.000Z',
    })
    expect(() => courseDateRange('2026-02-30', '', zone)).toThrow()
    expect(() => courseDateRange('2026-02-02', '2026-02-01', zone)).toThrow()
    expect(
      courseReminderDate({ startsAt: '2026-03-29T22:30:00Z', reminderDaysBefore: 1 }, zone),
    ).toBe('2026-03-29')
    expect(courseReminderDate(course(), zone)).toBeNull()
  })
})
