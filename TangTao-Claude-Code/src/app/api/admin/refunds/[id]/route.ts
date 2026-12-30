import { mutation } from '@/server/http'
import { approveRefund, approveRefundInput } from '@/server/services/proposals'
export const POST = mutation(approveRefundInput, ({ db, actor, body, params }) => db.tx(tx => approveRefund(tx, actor, params.id!, body)))
