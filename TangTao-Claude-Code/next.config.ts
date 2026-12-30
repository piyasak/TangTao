import { copyFileSync, mkdirSync } from 'node:fs'
import type { NextConfig } from 'next'
// The map's worker imports a second file by name. Bundling renames both and the map loses its streets, so they are served as they are.
mkdirSync('public/maplibre', { recursive: true })
for (const f of ['maplibre-gl-worker.mjs', 'maplibre-gl-shared.mjs']) copyFileSync(`node_modules/maplibre-gl/dist/${f}`, `public/maplibre/${f}`)
const config: NextConfig = {
  serverExternalPackages: ['@electric-sql/pglite', 'pg', 'sharp'],
  poweredByHeader: false,
  turbopack: { root: import.meta.dirname },
  headers: async () => [{ source: '/(.*)', headers: [
    { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
    { key: 'Permissions-Policy', value: 'geolocation=(self), microphone=(), camera=(self)' },
  ] }],
}
export default config
