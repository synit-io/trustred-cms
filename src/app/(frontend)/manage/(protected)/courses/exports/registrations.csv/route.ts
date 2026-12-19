import { APIError, createLocalReq } from 'payload'
import { getEditorialContext } from '@/lib/trustred/editorial'
import { registrationExport } from '@/lib/trustred/courses/registration-export'

export async function GET(request: Request) {
  const { payload, user } = await getEditorialContext()
  const req = await createLocalReq({ user: user ?? undefined }, payload)
  try {
    return await registrationExport(req, new URL(request.url).searchParams)
  } catch (error) {
    if (error instanceof APIError && [400, 403].includes(error.status)) {
      return new Response(null, { status: error.status, headers: { 'Cache-Control': 'no-store' } })
    }
    throw error
  }
}
