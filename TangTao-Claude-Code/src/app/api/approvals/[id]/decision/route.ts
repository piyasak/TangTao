import { AppError } from '@/domain/errors'
import { mutation } from '@/server/http'
import { decideProposal, decisionInput } from '@/server/services/proposals'
export const POST = mutation(decisionInput, async ({ db, actor, body, params }) => {
  const r = await db.tx(tx => decideProposal(tx, actor, params.id!, body))
  if ('refused' in r) throw new AppError('EXPIRED', r.refused === 'expired' ? 'ข้อเสนอหมดอายุแล้ว กรุณาเสนอใหม่' : 'ยอดหรือข้อมูลเปลี่ยนไปหลังเสนอ กรุณาเสนอใหม่')
  return r
})
