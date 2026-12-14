import { NextResponse, type NextRequest } from 'next/server'

export function proxy(request: NextRequest) {
  if (
    process.env.VERCEL_ENV &&
    (process.env.VERCEL_ENV !== 'preview' ||
      (process.env.RG_V2_SOURCE !== 'hosted-readonly' && process.env.RG_V2_SOURCE !== 'hosted-qualification') ||
      request.headers.get('host') !== process.env.VERCEL_URL)
  )
    return new NextResponse('Preview unavailable', { status: 404 })
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64')
  const dev = process.env.NODE_ENV === 'development'
  const policy = [
    "default-src 'self'",
    "script-src 'self' 'nonce-" + nonce + "'" + (dev ? " 'unsafe-eval'" : ''),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'" + (dev ? ' ws://127.0.0.1:* ws://localhost:*' : ''),
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
  const headers = new Headers(request.headers)
  headers.set('x-nonce', nonce)
  headers.set('Content-Security-Policy', policy)
  const response = NextResponse.next({ request: { headers } })
  response.headers.set('Content-Security-Policy', policy)
  response.headers.set('X-Content-Type-Options', 'nosniff')
  response.headers.set('Referrer-Policy', 'same-origin')
  if (process.env.VERCEL_ENV) {
    response.headers.set('Cache-Control', 'private, no-store')
    response.headers.set('X-Robots-Tag', 'noindex, nofollow')
  }
  return response
}
export const config = {
  matcher: ['/', '/recipes/:path*', '/kitchen', '/planner', '/shopping', '/today', '/pantry'],
}
