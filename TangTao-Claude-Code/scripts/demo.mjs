// One command for the local demo. `--reset` wipes the demo database and starts from the seed again.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const next = join(root, 'node_modules/next/dist/bin/next')
const port = process.env.PORT ?? '3000'
const env = { ...process.env, APP_MODE: 'demo', APP_ORIGIN: `http://localhost:${port}`, PORT: port, NEXT_TELEMETRY_DISABLED: '1' }
// The demo never needs these, so a value left in the shell cannot reach it.
for (const k of ['DATABASE_URL', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'XAI_API_KEY', 'LINE_OPS_ACCESS_TOKEN', 'LINE_OPS_CHANNEL_SECRET', 'SUPABASE_SERVICE_ROLE_KEY']) delete env[k]

if (!existsSync(next)) { console.error('ยังไม่ได้ติดตั้งแพ็กเกจ รัน npm install ก่อน'); process.exit(1) }
if (process.argv.includes('--reset')) {
  // Only the demo's own folder; the server must be stopped because PGlite holds these files open.
  const up = await fetch(`http://localhost:${port}/api/health`).then(() => true, () => false)
  if (up) { console.error(`ปิดเซิร์ฟเวอร์ที่พอร์ต ${port} ก่อน หรือกดรีเซ็ตที่หน้า /demo`); process.exit(1) }
  rmSync(join(root, '.data', 'pglite'), { recursive: true, force: true })
  console.log('ล้างข้อมูลเดโมแล้ว')
  if (process.argv.includes('--only')) process.exit(0)
}
if (!process.argv.includes('--no-build')) {
  const b = spawnSync(process.execPath, [next, 'build'], { cwd: root, env, stdio: 'inherit' })
  if (b.status) process.exit(b.status ?? 1)
}
console.log(`\nเปิด http://localhost:${port}/demo เพื่อเลือกบทบาท (PIN ผู้ดูแลในเดโม 246810)\n`)
const child = spawn(process.execPath, [next, 'start', '-H', '127.0.0.1', '-p', port], { cwd: root, env, stdio: 'inherit' })
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s))
child.on('exit', c => process.exit(c ?? 0))
