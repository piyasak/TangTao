// Asks the host to deploy main, then waits until staging answers with exactly the tested commit. Never prints the hook address.
const { DEPLOY_HOOK_URL, STAGING_ORIGIN, RELEASE_COMMIT, WAIT_SECONDS = '1200', POLL_SECONDS = '10' } = process.env
const stop = why => { console.error(why); process.exit(1) }
if (!DEPLOY_HOOK_URL || !STAGING_ORIGIN || !RELEASE_COMMIT) stop('DEPLOY_HOOK_URL, STAGING_ORIGIN and RELEASE_COMMIT are required')
const get = path => fetch(new URL(path, STAGING_ORIGIN), { redirect: 'manual', signal: AbortSignal.timeout(15_000) })
const sleep = s => new Promise(r => setTimeout(r, s * 1000))

const hook = await fetch(DEPLOY_HOOK_URL, { method: 'POST', signal: AbortSignal.timeout(30_000) }).catch(() => null)
if (!hook?.ok) stop(`The host refused the deploy request (${hook ? `HTTP ${hook.status}` : 'no answer'})`)
console.log('Deploy requested. Waiting for the new version.')

let last = 'no answer'
for (const end = Date.now() + Number(WAIT_SECONDS) * 1000; Date.now() < end; await sleep(Number(POLL_SECONDS))) {
  const h = await get('/api/health').then(r => r.json()).catch(() => null)
  last = h ? `ok=${h.ok} mode=${h.mode} commit=${h.commit}` : 'no answer'
  if (!h?.ok || h.commit !== RELEASE_COMMIT) continue
  if (h.mode !== 'pilot') stop(`Staging must run APP_MODE=pilot, but it says ${h.mode}`)
  const demo = await get('/demo')
  if (demo.status !== 404) stop(`/demo must be 404 on staging, but it is ${demo.status}`)
  console.log(`Staging is healthy on ${RELEASE_COMMIT.slice(0, 7)}`)
  process.exit(0)
}
stop(`Staging did not reach ${RELEASE_COMMIT.slice(0, 7)} in time. Last answer: ${last}. If main has moved on, run the workflow again.`)
