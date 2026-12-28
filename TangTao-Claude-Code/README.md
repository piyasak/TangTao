# ตั้งเตา TangTao

Marketplace for moo krata, shabu and jaew hon at home, run by one person. Five roles, stove deposits, partner commissions, a double-entry ledger, and a Grok operations assistant that can propose but never approve.

**This is a local demo plus sandbox adapters. It has never been connected to a real LINE, Stripe, xAI or Supabase account.** See [IMPLEMENTATION.md](IMPLEMENTATION.md) for what is and is not proven.

## Run it

Needs Node 22+ (tested on the version in the implementation notes). No accounts, keys or database server.

```bash
npm install
```
```bash
npm run demo
```

Open <http://localhost:3000/demo> and pick a role. The founder's confirmation PIN in the demo is `246810`.

Reset to the starting data (stop the app first, or use the reset button on `/demo` while it runs):

```bash
npm run demo:reset
```

Data is kept in `.data/pglite` between runs. The demo clock starts at 28 Dec 2026 16:00 Bangkok and only moves when you press the time buttons in the yellow bar.

## Roles

| Role | Opens at | Demo person |
|---|---|---|
| Customer | `/shop`, `/checkout`, `/orders` | พลอย, น่าน |
| Store | `/merchant`, `/merchant/setup`, `/merchant/money` | สมชาย (ครัวล้อมวง), มาลี (ชาบูบ้านสวน), เล็ก (new, not set up) |
| Agency | `/agency` | บีม |
| Affiliate | `/affiliate` | เจน |
| Founder | `/admin`, `/admin/approvals`, `/admin/grok`, `/admin/orders`, `/admin/stores`, `/admin/finance`, `/admin/jobs`, `/admin/audit` | ผู้ดูแลแพลตฟอร์ม |

Role switching exists only with `APP_MODE=demo` on a loopback address. In pilot mode customers sign in with LINE and operators with Supabase Auth; a sign-in never grants a role.

## Checks

| Command | What it does |
|---|---|
| `npm run lint` / `npm run typecheck` | ESLint, TypeScript strict |
| `npm test` | Domain, database, security and AI tests on embedded Postgres (PGlite) |
| `npm run test:pg` | Same tests on a real, disposable Postgres (`TEST_DATABASE_URL`) |
| `npm run test:e2e` | Build, then browser tests for all roles at 360/390/768/1440px, with axe |
| `npm run shots` | Regenerate `docs/screenshots` |
| `npm run demo:line -- "สรุปเมื่อวาน"` | Send a signed LINE message to the running demo |

## Layout

| Path | Contents |
|---|---|
| `src/domain` | Pure rules: money (integer satang), pricing, ledger splits, order states, attribution, Bangkok time |
| `src/server/services` | Transactions: orders, payments, returns, finance, proposals, jobs, partners |
| `src/server/adapters` | LINE, Stripe test, Supabase Auth and Storage. All fail closed |
| `src/server/ai` | Tool registry with L1–L3 policy, Thai planner for the demo and fallback, xAI adapter |
| `src/server/demo` | Fixtures and seed |
| `supabase/migrations` | Schema, guards, row security, private bucket |
| `supabase/local` | Stand-in for Supabase's roles, used by the demo and tests only |

## Documents

[Thai walkthrough](docs/walkthrough-th.md) · [LINE commands](docs/line-commands.md) · [Endpoints](docs/api.md) · [Approval policy](docs/approval-policy.md) · [Jobs and incidents](docs/jobs-and-incidents.md) · [Deploy and roll back](docs/deployment.md) · [Choosing a scheduler and n8n](docs/scheduler.md) · [Provider constraints](docs/providers.md) · [Progress and evidence](IMPLEMENTATION.md)
