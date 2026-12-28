import { z } from 'zod'
import { AppError } from '@/domain/errors'
import { config } from '../config'

/** Operators (stores, partners, founder) sign in with Supabase Auth. Only the server talks to it. */
export async function verifyPassword(email: string, password: string): Promise<{ subject: string }> {
  const { url, anonKey } = config().supabase
  if (!url || !anonKey) throw new AppError('DISABLED', 'ยังไม่เปิดเข้าสู่ระบบสำหรับผู้ดูแล')
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: 'POST', signal: AbortSignal.timeout(10_000), headers: { apikey: anonKey, 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })
  const body = z.object({ user: z.object({ id: z.uuid() }) }).safeParse(await res.json().catch(() => null))
  if (!res.ok || !body.success) throw new AppError('UNAUTHENTICATED', 'อีเมลหรือรหัสผ่านไม่ถูกต้อง')
  return { subject: body.data.user.id }
}
