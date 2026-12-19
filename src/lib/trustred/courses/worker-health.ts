import type { CourseSettings } from '@/payload-types'

const day = 86_400_000

// Daily checkpoints are UTC schedule slots. The reminder selector converts the
// slot to the site's calendar date, independently of the worker host timezone.
export function dueSlot(now: Date, hour: number, last?: string | null) {
  const today = new Date(now)
  today.setUTCHours(hour, 0, 0, 0)
  if (!last) return today <= now ? today : null
  const latest = today <= now ? today.getTime() : today.getTime() - day
  if (Date.parse(last) >= latest) return null
  // Only reminders can need older dates. A course cannot request more than 60 days.
  const next = hour === 7 ? Math.max(Date.parse(last) + day, latest - 60 * day) : latest
  return new Date(next)
}

// Allow two of the worker's five-minute intervals. The worker starts in paused mode.
export const maxHeartbeatAge = 10 * 60 * 1000

export function hasRecentHeartbeat(heartbeat?: string | null, now = Date.now()) {
  const age = now - Date.parse(heartbeat ?? '')
  return age >= 0 && age <= maxHeartbeatAge
}

export const taskNames = {
  heartbeat: 'Lebenszeichen',
  payments: 'Zahlungsabgleich',
  notifications: 'Kursänderungen',
  drain: 'Versandlauf',
  reminders: 'Erinnerungen',
  retention: 'Bereinigung',
}

type Checkpoints = Pick<
  CourseSettings,
  | 'workerHeartbeatAt'
  | 'workerPaymentsAt'
  | 'workerNotificationsAt'
  | 'workerDrainAt'
  | 'workerRemindersAt'
  | 'workerRetentionAt'
>

export function staleWorkerTasks(runs: Checkpoints, now: Date) {
  const failures: (keyof typeof taskNames)[] = []
  for (const [task, value] of [
    ['heartbeat', runs.workerHeartbeatAt],
    ['payments', runs.workerPaymentsAt],
    ['notifications', runs.workerNotificationsAt],
    ['drain', runs.workerDrainAt],
  ] as const) {
    if (!hasRecentHeartbeat(value, now.getTime())) failures.push(task)
  }
  for (const [task, hour, last] of [
    ['reminders', 7, runs.workerRemindersAt],
    ['retention', 3, runs.workerRetentionAt],
  ] as const) {
    if (task === 'retention' && process.env.TRUSTRED_COURSE_FAILURE_RETENTION !== 'true') continue
    const slot = dueSlot(now, hour, last)
    if (
      (last != null && !(Date.parse(last) <= now.getTime())) ||
      (slot && now.getTime() - slot.getTime() > maxHeartbeatAge)
    )
      failures.push(task)
  }
  return failures
}
