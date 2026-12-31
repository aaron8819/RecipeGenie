import { NextResponse, type NextRequest } from "next/server"

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const isDev = process.env.NODE_ENV === 'development';
  // Normalized NextRequest headers cannot prove raw Host uniqueness. Only the
  // separate loopback verification ingress may add a local production origin.

  // Content Security Policy with nonce-based script execution
  // Nonce allows only scripts with matching nonce attribute, blocking XSS
  // 'unsafe-eval' still required for Next.js hydration/React
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'unsafe-eval'`,
    "style-src 'self' 'unsafe-inline'", // Required for Radix UI + Tailwind
    "img-src 'self' data: https: blob:", // Allow HTTPS images from any domain for recipe URLs
    "font-src 'self' data:",
    // In dev: allow localhost for HMR WebSocket
    isDev
      ? "connect-src 'self' https://*.supabase.co wss://*.supabase.co ws://localhost:* http://localhost:* ws://127.0.0.1:* http://127.0.0.1:*"
      : "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "upgrade-insecure-requests"
  ].join('; ');

  // Next.js reads the request CSP to nonce its inline startup scripts.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  const headers = response.headers;
  headers.set('Content-Security-Policy', csp);
  if (process.env.RECIPE_GENIE_E2E_TARGET === 'local') {
    headers.set('Cache-Control', 'private, no-store');
    headers.append('Vary', 'Host, X-Forwarded-Host, Forwarded');
  }
  headers.set('x-nonce', nonce);
  headers.set('X-Frame-Options', 'DENY');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  // HSTS (only on HTTPS)
  if (request.nextUrl.protocol === 'https:') {
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public folder
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
}
