import { afterEach, expect, it, vi } from 'vitest'

import { staleWorkerTasks } from '@/lib/trustred/courses/worker-health'

afterEach(() => vi.unstubAllEnvs())

function daily(time: string, reminders?: string, retention?: string) {
  const at = '2027-03-28T' + time + ':00Z'
  return staleWorkerTasks(
    {
      workerHeartbeatAt: at,
      workerPaymentsAt: at,
      workerDrainAt: at,
      workerNotificationsAt: at,
      workerRemindersAt: reminders,
      workerRetentionAt: retention,
    },
    new Date(at),
  )
}

it('allows first startup and two intervals for daily work, then flags missed or invalid runs', () => {
  vi.stubEnv('TRUSTRED_COURSE_FAILURE_RETENTION', undefined)
  expect(daily('06:59')).toEqual([])
  expect(daily('07:10', '2027-03-27T07:00:00Z')).toEqual([])
  expect(daily('07:11', '2027-03-27T07:00:00Z')).toEqual(['reminders'])
  expect(daily('07:11')).toEqual(['reminders'])
  expect(daily('07:11', '2027-03-28T07:00:00Z')).toEqual([])
  expect(daily('07:11', 'invalid')).toEqual(['reminders'])
  expect(daily('07:11', '2027-03-29T07:00:00Z')).toEqual(['reminders'])
})

it('only monitors cleanup when enabled and catches an overdue previous day before the next slot', () => {
  vi.stubEnv('TRUSTRED_COURSE_FAILURE_RETENTION', 'true')
  expect(daily('03:11')).toEqual(['retention'])
  expect(daily('03:11', undefined, '2027-03-28T03:00:00Z')).toEqual([])
  expect(daily('02:01', '2027-03-26T07:00:00Z', '2027-03-26T03:00:00Z')).toEqual([
    'reminders',
    'retention',
  ])
})
