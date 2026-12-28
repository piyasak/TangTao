import { defineConfig, devices } from '@playwright/test'
import { BASE_PORT } from './e2e/ports'
/** One server and one throwaway database per worker, so tests can run side by side without seeing each other's data. */
const workers = Number(process.env.E2E_WORKERS ?? 3)
export default defineConfig({
  testDir: 'e2e', testMatch: process.env.SHOTS ? 'screenshots.ts' : '*.spec.ts', workers, fullyParallel: true, retries: 0, timeout: 45_000, expect: { timeout: 7_000 }, reporter: [['list']], outputDir: 'test-results',
  use: { ...devices['Desktop Chrome'], locale: 'th-TH', timezoneId: 'Asia/Bangkok', actionTimeout: 7_000, navigationTimeout: 10_000 },
  // Own ports and data folders, wiped each run: tests never touch the demo you are using. Needs `npm run build` first.
  webServer: Array.from({ length: workers }, (_, i) => {
    const port = BASE_PORT + i, dir = `.data/e2e-${i}`
    return { command: `node -e "require('fs').rmSync('${dir}',{recursive:true,force:true})" && exec node node_modules/next/dist/bin/next start -H 127.0.0.1 -p ${port}`, port, reuseExistingServer: false, timeout: 60_000, env: { APP_MODE: 'demo', APP_ORIGIN: `http://localhost:${port}`, TANGTAO_DATA_DIR: dir, NEXT_TELEMETRY_DISABLED: '1' } }
  }),
})
