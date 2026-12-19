import type { ParticipantParams } from '@/lib/trustred/courses/participant-lists'
import { ParticipantList } from './ParticipantList'

export default async function Registrations({
  searchParams,
}: {
  searchParams: Promise<ParticipantParams>
}) {
  return <ParticipantList params={await searchParams} />
}
