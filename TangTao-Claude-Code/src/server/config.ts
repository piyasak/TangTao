import { AppError } from '@/domain/errors'

/**
 * Integrations fail closed: nothing runs unless APP_MODE is set, demo never leaves this machine,
 * and there is deliberately no "live" value for any provider.
 */
export type AppMode = 'demo' | 'pilot'
export interface Config {
  mode: AppMode
  origin: string | null
  databaseUrl: string | null
  dataDir: string
  cronSecret: string | null
  payments: { provider: 'mock' | 'stripe_test' | 'disabled'; secretKey: string | null; webhookSecret: string | null; depositEnabled: boolean; methods: string[] }
  line: { provider: 'mock' | 'line' | 'disabled'; miniAppChannelId: string | null; liffId: string | null; opsChannelSecret: string | null; opsAccessToken: string | null; pushEnabled: boolean; /** Messages to stores have their own switch, on top of pushEnabled. */ storeAlerts: boolean }
  grok: { provider: 'mock' | 'xai' | 'disabled'; apiKey: string | null; model: string | null; inputUsdPerMtok: number; outputUsdPerMtok: number; timeoutMs: number; /** Both must be set, or AI makes no pictures. */ imageModel: string | null; imageUsd: number }
  supabase: { url: string | null; anonKey: string | null; serviceKey: string | null }
}

export const DEMO_STRIPE_SECRET = 'whsec_demo_local_only'
export const DEMO_LINE_SECRET = 'demo-line-secret-local-only'
export const DEMO_CRON_SECRET = 'demo-cron-local-only'
export const DEMO_PIN = '246810'

type Env = Record<string, string | undefined>
const isLoopbackUrl = (u: string) => ['localhost', '127.0.0.1', '::1', '[::1]'].includes(new URL(u).hostname)

export function loadConfig(env: Env = process.env): Config {
  const s = (k: string) => env[k]?.trim() || null
  const mode = s('APP_MODE')
  if (mode !== 'demo' && mode !== 'pilot') throw new AppError('DISABLED', 'ระบบยังไม่ได้ตั้งค่า APP_MODE (demo หรือ pilot)')
  if (mode === 'demo') {
    if (env.VERCEL || env.VERCEL_ENV) throw new AppError('DISABLED', 'โหมดทดลองทำงานในเครื่องเท่านั้น')
    if (s('DATABASE_URL') && !isLoopbackUrl(s('DATABASE_URL')!)) throw new AppError('DISABLED', 'โหมดทดลองห้ามต่อฐานข้อมูลภายนอก')
    // Real credentials in the environment are ignored on purpose, so a demo can never call out.
    return {
      mode, origin: s('APP_ORIGIN'), databaseUrl: s('DATABASE_URL'), dataDir: s('TANGTAO_DATA_DIR') ?? '.data', cronSecret: DEMO_CRON_SECRET,
      payments: { provider: 'mock', secretKey: null, webhookSecret: DEMO_STRIPE_SECRET, depositEnabled: true, methods: ['promptpay', 'card'] },
      line: { provider: 'mock', miniAppChannelId: null, liffId: null, opsChannelSecret: DEMO_LINE_SECRET, opsAccessToken: null, pushEnabled: false, storeAlerts: true },
      grok: { provider: 'mock', apiKey: null, model: null, inputUsdPerMtok: 1, outputUsdPerMtok: 1, timeoutMs: 20_000, imageModel: null, imageUsd: 0.04 },
      supabase: { url: null, anonKey: null, serviceKey: null },
    }
  }
  const databaseUrl = s('DATABASE_URL')
  if (!databaseUrl) throw new AppError('DISABLED', 'ยังไม่ได้ตั้งค่า DATABASE_URL')
  const stripeKey = s('STRIPE_SECRET_KEY')
  if (stripeKey && !/^(sk|rk)_test_/.test(stripeKey)) throw new AppError('DISABLED', 'อนุญาตเฉพาะ Stripe test key')
  const stripeReady = stripeKey && s('STRIPE_WEBHOOK_SECRET') && env.PAYMENTS_PROVIDER === 'stripe_test'
  const lineReady = env.LINE_PROVIDER === 'line' && s('LINE_MINIAPP_CHANNEL_ID')
  const price = (k: string) => { const n = Number(s(k)); return Number.isFinite(n) && n > 0 ? n : 0 }
  const [inP, outP] = [price('XAI_INPUT_USD_PER_MTOK'), price('XAI_OUTPUT_USD_PER_MTOK')]
  // Without prices the daily cap cannot be enforced, so the model stays off.
  const grokReady = env.GROK_PROVIDER === 'xai' && s('XAI_API_KEY') && s('GROK_MODEL') && inP && outP
  return {
    mode, origin: s('APP_ORIGIN'), databaseUrl, dataDir: '.data', cronSecret: s('CRON_SECRET'),
    payments: { provider: stripeReady ? 'stripe_test' : 'disabled', secretKey: stripeKey, webhookSecret: s('STRIPE_WEBHOOK_SECRET'), depositEnabled: env.DEPOSIT_VIA_STRIPE_VERIFIED === 'true', methods: (s('STRIPE_PAYMENT_METHODS') ?? 'card').split(',').map(m => m.trim()) },
    line: { provider: lineReady ? 'line' : 'disabled', miniAppChannelId: s('LINE_MINIAPP_CHANNEL_ID'), liffId: s('NEXT_PUBLIC_LIFF_ID'), opsChannelSecret: s('LINE_OPS_CHANNEL_SECRET'), opsAccessToken: s('LINE_OPS_ACCESS_TOKEN'), pushEnabled: env.LINE_PUSH_ENABLED === 'true', storeAlerts: !!lineReady && env.LINE_PUSH_ENABLED === 'true' && env.LINE_STORE_ALERTS_ENABLED === 'true' && !!s('LINE_OPS_ACCESS_TOKEN') },
    grok: { provider: grokReady ? 'xai' : 'disabled', apiKey: s('XAI_API_KEY'), model: s('GROK_MODEL'), inputUsdPerMtok: inP, outputUsdPerMtok: outP, timeoutMs: Number(s('GROK_TIMEOUT_MS')) || 20_000, imageModel: grokReady && price('XAI_IMAGE_USD') ? s('GROK_IMAGE_MODEL') : null, imageUsd: price('XAI_IMAGE_USD') },
    supabase: { url: s('SUPABASE_URL'), anonKey: s('SUPABASE_ANON_KEY'), serviceKey: s('SUPABASE_SERVICE_ROLE_KEY') },
  }
}

export const config = () => loadConfig()
export const isDemo = () => process.env.APP_MODE === 'demo'
