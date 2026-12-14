import { pilotStatus } from '@/features/recipes/session'
export async function GET() {
  const version = await pilotStatus()
  return Response.json(
    { version },
    { status: version ? 200 : 401, headers: { 'Cache-Control': 'private, no-store' } }
  )
}
