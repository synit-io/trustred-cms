import type { ParticipantParams } from '@/lib/trustred/courses/participant-lists'
import { ParticipantList } from '../registrations/ParticipantList'

export default async function Waitlist({
  searchParams,
}: {
  searchParams: Promise<ParticipantParams>
}) {
  return <ParticipantList params={await searchParams} waitlist />
}
