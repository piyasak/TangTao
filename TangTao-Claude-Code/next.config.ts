import type { NextConfig } from 'next'
const config: NextConfig = {
  serverExternalPackages: ['@electric-sql/pglite', 'pg'],
  poweredByHeader: false,
  turbopack: { root: import.meta.dirname },
  headers: async () => [{ source: '/(.*)', headers: [
    { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
    { key: 'Permissions-Policy', value: 'geolocation=(), microphone=(), camera=(self)' },
  ] }],
}
export default config
