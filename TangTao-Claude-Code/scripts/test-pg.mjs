// Runs the same suite against a real Postgres. Needs a disposable server you are allowed to create databases on.
import { spawnSync } from 'node:child_process'
if (!process.env.TEST_DATABASE_URL) { console.error('Set TEST_DATABASE_URL to a disposable local Postgres, e.g. postgres://postgres@127.0.0.1:5432/postgres'); process.exit(1) }
process.exit(spawnSync('npx', ['vitest', 'run'], { stdio: 'inherit' }).status ?? 1)
