import type { CourseRegistration } from '@/payload-types'

type Status = CourseRegistration['status']

const decisions = {
  approve: { status: 'approved', template: 'approved' },
  reject: { status: 'rejected', template: 'rejected' },
  waitlist: { status: 'waitlisted', template: 'waitlisted' },
  promote: { status: 'approved', template: 'promoted' },
  cancel: { status: 'cancelled', template: 'cancelled' },
} as const

export type DecisionAction = keyof typeof decisions

const actions: Record<Status, readonly DecisionAction[]> = {
  submitted: ['approve', 'reject'],
  pending_review: ['approve', 'reject', 'waitlist', 'cancel'],
  waitlisted: ['promote', 'reject', 'cancel'],
  approved: ['waitlist', 'cancel'],
  rejected: [],
  cancelled: [],
}

export function allowedActions(status: Status) {
  return actions[status]
}

export function resendTemplate(status: Status) {
  if (status === 'submitted') return null
  return status === 'pending_review' ? 'registration_received' : status
}

export function transition(status: Status, action: string) {
  if (action === 'resend') {
    const template = resendTemplate(status)
    return template ? ({ status, template } as const) : null
  }
  const decision = allowedActions(status).find((key) => key === action)
  return decision ? decisions[decision] : null
}
